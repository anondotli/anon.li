import "server-only"

import { createHmac } from "node:crypto"

import { cimd } from "@better-auth/cimd"
import { fetchClientMetadataResource } from "@better-auth/cimd/node"
import { tryGetCurrentAuthEndpointContext } from "@better-auth/core/context"
import { APIError } from "@better-auth/core/error"
import { mcp } from "@better-auth/mcp"
import { betterAuth } from "better-auth"
import { prismaAdapter } from "better-auth/adapters/prisma"
import { createAuthMiddleware, getSessionFromCtx } from "better-auth/api"
import { nextCookies } from "better-auth/next-js"
import { twoFactor, magicLink, captcha, organization, jwt } from "better-auth/plugins"
import { headers } from "next/headers"

import { trackServerEvent } from "@/lib/analytics/posthog.server"
import { EMAIL_LINK_TTL_SECONDS, emailChangeLink, readEmailChangeToken } from "@/lib/auth/email-change"
import {
    sendAccountVerificationEmail,
    sendEmailChangeConfirmationEmail,
    sendEmailChangeVerificationEmail,
    sendMagicLinkEmail,
    sendOrganizationInvitationEmail,
    sendPasswordResetEmail,
    sendWelcomeEmail,
} from "@/lib/email/send"
import { env } from "@/lib/env"
import { isRateLimitOutage, rateLimit } from "@/lib/infra/rate-limit"
import { MCP_OAUTH_SCOPES, getMcpIssuer, getMcpResource } from "@/lib/mcp/oauth-metadata"
import {
    assertInvitationPending,
    assertInvitationSeatAvailable,
    prepareOrganizationDeletion,
    revokeRemovedMemberAccess,
} from "@/lib/org/lifecycle"
import { getOrgSeatLimit } from "@/lib/org/seats"
import { prisma } from "@/lib/prisma"
import { publicEnv } from "@/lib/public-env"
import { finalizeEmailChange } from "@/lib/services/account-email"
import {
    recordInvitationSent,
    recordMemberAdded,
    recordMemberRemoved,
    recordMemberRoleChanged,
} from "@/lib/services/audit"
import { validateOrganizationName } from "@/lib/validations/organization"
import { purgePersonalVaultKeysOps } from "@/lib/vault/personal-purge"

import {
    emailChangeBeforeHook,
    mcpOAuthBeforeHook,
    organizationAfterHook,
    organizationBeforeHook,
    rateLimitedAuthError,
    twoFactorSessionAfterHook,
} from "./hooks"
import { ac, roles } from "./permissions"

const ACCOUNT_DELETION_PENDING_MESSAGE = "Account deletion is already in progress for this user."

function normalizeAuthEmail(value: unknown): string | null {
    if (typeof value !== "string") return null
    const normalized = value.trim().toLowerCase()
    return normalized.length > 0 ? normalized : null
}

/**
 * Build a stable, opaque limiter key from sensitive auth input. The normalized
 * email or actor id must influence the bucket, but must never appear in a Redis
 * key or in an error that quotes one.
 */
function authRateLimitIdentifier(kind: "actor" | "target", value: string): string {
    const secret = env.AUTH_SECRET
    if (!secret) throw new Error("AUTH_SECRET is required for auth rate limiting")

    const digest = createHmac("sha256", secret).update(`auth-rate-limit:${kind}:`).update(value).digest("hex")

    return `${kind}:${digest}`
}

/**
 * The user who PERFORMED the current request, for org member-lifecycle audit
 * attribution (better-auth's member hooks expose only the affected member, not
 * the actor). Resolved from the acting session; null if it can't be resolved.
 */
async function resolveActorId(): Promise<string | null> {
    try {
        const session = await auth.api.getSession({ headers: await headers() })
        return session?.user?.id ?? null
    } catch {
        return null
    }
}

async function hasDeletionRequest(userId: string): Promise<boolean> {
    const request = await prisma.deletionRequest.findUnique({
        where: { userId },
        select: { id: true },
    })

    return Boolean(request)
}

/** better-auth's signing secret; the email-change links are JWTs signed with it. */
async function authSecret(): Promise<string> {
    return (await auth.$context).secret
}

interface EndpointContextLike {
    path?: string
    query?: unknown
    context?: { secret?: string }
}

/** The email-change token a `/verify-email` request carries, or null for any other request. */
async function emailChangeOfRequest(ctx: EndpointContextLike | null | undefined) {
    if (ctx?.path !== "/verify-email" || !ctx.context?.secret) return null
    const token = ctx.query && typeof ctx.query === "object" ? (ctx.query as { token?: unknown }).token : undefined
    return readEmailChangeToken(token, ctx.context.secret)
}

export const auth = betterAuth({
    database: prismaAdapter(prisma, { provider: "postgresql" }),
    secret: env.AUTH_SECRET,
    baseURL: publicEnv.NEXT_PUBLIC_APP_URL,

    emailAndPassword: {
        enabled: true,
        // Accounts start with a magic link or a social provider. The password
        // sign-up endpoint is public and hashes before any rate limit applies.
        disableSignUp: true,
        requireEmailVerification: true,
        revokeSessionsOnPasswordReset: true,
        sendResetPassword: async ({ user, url }) => {
            await sendPasswordResetEmail(user.email, url)
        },
        onPasswordReset: async ({ user }) => {
            // A reset re-derives the user's vault key, so their personal owner
            // keys and userSecurity row are unrecoverable and must be cleared.
            // Org-owned owner keys are sealed to the org vault key (not this
            // user's) and are the sole copy — purgePersonalVaultKeysOps excludes
            // them so a member's reset never bricks the team's org drops.
            await prisma.$transaction(purgePersonalVaultKeysOps(user.id))
        },
    },

    emailVerification: {
        autoSignInAfterVerification: true,
        sendOnSignIn: true,
        expiresIn: EMAIL_LINK_TTL_SECONDS,
        sendVerificationEmail: async ({ user, url, token }) => {
            // better-auth also mails the second email-change link through here
            // (to the NEW address, once the current one confirmed); it gets its
            // own wording and lands on the email-change page.
            const change = await readEmailChangeToken(token, await authSecret())
            if (change?.stage === "verify-new") {
                await sendEmailChangeVerificationEmail(user.email, emailChangeLink(url, "complete"))
                return
            }
            await sendAccountVerificationEmail(user.email, url)
        },
        // Email/password sign-ups are created unverified; welcome them once
        // they prove the address (see databaseHooks.user.create.after).
        afterEmailVerification: async (user) => {
            // Committing an email change re-runs this for the new address: not
            // a new account, so no welcome.
            if (await emailChangeOfRequest(tryGetCurrentAuthEndpointContext())) return
            if (user.email) await sendWelcomeEmail(user.email, user.id)
        },
    },

    // Closed over HTTP only; auth.api calls still work.
    disabledPaths: [
        // Magic-link and social sign-in create a session before 2FA is passed, and
        // these ask it for nothing more than the account password. The app's own
        // actions (actions/two-factor.ts) also require a current code.
        "/two-factor/enable",
        "/two-factor/disable",
        "/two-factor/get-totp-uri",
        "/two-factor/generate-backup-codes",
        "/two-factor/send-otp",
        "/two-factor/verify-otp",
        // Account endpoints with the same gap that nothing here calls.
        "/update-user",
        "/update-session",
        "/change-password",
        "/link-social",
        "/unlink-account",
        "/list-accounts",
        "/account-info",
        "/get-access-token",
        "/refresh-token",
        "/list-sessions",
        "/revoke-session",
        "/revoke-sessions",
        "/revoke-other-sessions",
        // Unused endpoints of the OAuth provider and JWT plugins. The MCP flow
        // needs only authorize, consent, token, register, revoke and jwks.
        "/token",
        "/oauth2/create-client",
        "/oauth2/update-client",
        "/oauth2/delete-client",
        "/oauth2/client/rotate-secret",
        "/oauth2/get-client",
        "/oauth2/get-clients",
        "/oauth2/public-client",
        "/oauth2/public-client-prelogin",
        "/oauth2/get-consent",
        "/oauth2/get-consents",
        "/oauth2/update-consent",
        "/oauth2/delete-consent",
        "/oauth2/continue",
        "/oauth2/userinfo",
        "/oauth2/introspect",
        "/oauth2/end-session",
        "/oauth2/end-session/confirm",
    ],

    // Optional sign-in providers, registered only when configured (lib/env.ts
    // requires each ID/secret pair together).
    socialProviders: {
        ...(env.AUTH_GITHUB_ID && env.AUTH_GITHUB_SECRET
            ? { github: { clientId: env.AUTH_GITHUB_ID, clientSecret: env.AUTH_GITHUB_SECRET } }
            : {}),
        ...(env.AUTH_GOOGLE_ID && env.AUTH_GOOGLE_SECRET
            ? { google: { clientId: env.AUTH_GOOGLE_ID, clientSecret: env.AUTH_GOOGLE_SECRET } }
            : {}),
    },

    plugins: [
        magicLink({
            sendMagicLink: async ({ email, url }) => {
                const { host } = new URL(url)
                await sendMagicLinkEmail(email, url, host)
            },
        }),
        captcha({
            provider: "cloudflare-turnstile",
            secretKey: env.TURNSTILE_SECRET_KEY,
            endpoints: ["/sign-in/magic-link"],
        }),
        twoFactor({
            issuer: "anon.li",
            backupCodeOptions: { amount: 8, length: 16, storeBackupCodes: "encrypted" },
        }),
        // Signs the MCP access tokens (EdDSA, keys in the `jwks` table). The
        // issuer stays the bare origin, as in 1.6, so the root RFC 8414 document
        // and clients' cached issuer remain valid.
        jwt({ jwt: { issuer: getMcpIssuer() }, disableSettingJwtHeader: true }),
        mcp({
            resource: getMcpResource(),
            // allowedScopes must be explicit: the Prisma adapter cannot seed a
            // NULL text[] for the resource row.
            resources: [{ identifier: getMcpResource(), name: "anon.li MCP", allowedScopes: [...MCP_OAUTH_SCOPES] }],
            // Signed-out authorize requests land on the consent page, which
            // bounces through /login (and /2fa) with a callbackUrl back to itself.
            loginPage: "/oauth/consent",
            consentPage: "/oauth/consent",
            scopes: [...MCP_OAUTH_SCOPES],
            advertisedMetadata: { scopes_supported: [...MCP_OAUTH_SCOPES] },
            grantTypes: ["authorization_code", "refresh_token"],
            accessTokenExpiresIn: 60 * 60, // 1 hour
            refreshTokenExpiresIn: 60 * 60 * 24 * 14, // 14 days
            // Dynamic Client Registration stays open for existing MCP clients
            // (deprecated by MCP 2026-07-28 in favour of CIMD, enabled below).
            allowDynamicClientRegistration: true,
            allowUnauthenticatedClientRegistration: true,
            // A single protected resource: every client may target it, including
            // clients imported from 1.6 that carry no client↔resource link.
            enforcePerClientResources: false,
        }),
        cimd({ fetchClientMetadataResource, metadataProfile: "mcp-2026-07-28" }),
        organization({
            ac,
            roles,
            creatorRole: "owner",
            // Seat enforcement: a member can't be added beyond the org's paid seats.
            membershipLimit: (_user, org) => getOrgSeatLimit(org.id),
            sendInvitationEmail: async (data) => {
                const url = `${publicEnv.NEXT_PUBLIC_APP_URL}/accept-invitation/${data.id}`
                const inviterName = data.inviter.user.name || data.inviter.user.email
                await sendOrganizationInvitationEmail(data.email, url, data.organization.name, inviterName)
            },
            // Populate the org audit trail for member lifecycle events. These run
            // server-side so they can't be bypassed by direct authClient calls.
            // The acting admin is resolved from the session (resolveActorId), with
            // the affected member as the target; on self-accept actor == target.
            organizationHooks: {
                // Validate team names server-side (they're rendered into invitation
                // emails — reject auto-linkable/control-char phishing payloads).
                beforeCreateOrganization: async ({ organization }) => {
                    const result = validateOrganizationName(organization.name)
                    if (result.error || !result.name) {
                        throw APIError.from("BAD_REQUEST", {
                            message: result.error ?? "Invalid team name",
                            code: "INVALID_ORG_NAME",
                        })
                    }
                    return { data: { ...organization, name: result.name } }
                },
                beforeUpdateOrganization: async ({ organization }) => {
                    if (organization.name !== undefined) {
                        const result = validateOrganizationName(organization.name)
                        if (result.error || !result.name) {
                            throw APIError.from("BAD_REQUEST", {
                                message: result.error ?? "Invalid team name",
                                code: "INVALID_ORG_NAME",
                            })
                        }
                        return { data: { ...organization, name: result.name } }
                    }
                    return undefined
                },
                // Product analytics: a new team (organization) was created.
                // `user` is the creator (verified against better-auth's hook payload).
                afterCreateOrganization: async ({ organization, user }) => {
                    trackServerEvent(user.id, "team_created", {
                        team_id: organization.id,
                    })
                },
                // Runs for the creator of a new team, not for an accepted invitation.
                afterAddMember: async ({ member, organization }) => {
                    const actorId = (await resolveActorId()) ?? member.userId
                    recordMemberAdded({
                        actorId,
                        targetUserId: member.userId,
                        organizationId: organization.id,
                        role: member.role,
                    })
                },
                afterAcceptInvitation: async ({ member, organization }) => {
                    recordMemberAdded({
                        actorId: member.userId,
                        targetUserId: member.userId,
                        organizationId: organization.id,
                        role: member.role,
                    })
                    // Product analytics: attribute the seat to the joining member so
                    // their activation journey stays trackable.
                    trackServerEvent(member.userId, "seat_added", {
                        team_id: organization.id,
                        role: member.role,
                    })
                },
                afterRemoveMember: async ({ member, organization }) => {
                    const actorId = (await resolveActorId()) ?? member.userId
                    recordMemberRemoved({
                        actorId,
                        targetUserId: member.userId,
                        organizationId: organization.id,
                        role: member.role,
                    })
                    // Revoke the removed member's grant to the org vault key (soft
                    // revocation) and their org API keys, and persistently flag that
                    // a key rotation is recommended (full forward secrecy needs an
                    // admin to rotate, since the removed member could have cached the
                    // key). The team page reads keyRotationRecommendedAt to show the
                    // banner; a successful rotation clears it. Awaited so it can't be
                    // cut off when the invocation ends; failures are logged inside.
                    await revokeRemovedMemberAccess(organization.id, member.userId)
                },
                afterUpdateMemberRole: async ({ member, previousRole, organization }) => {
                    const actorId = (await resolveActorId()) ?? member.userId
                    recordMemberRoleChanged({
                        actorId,
                        targetUserId: member.userId,
                        organizationId: organization.id,
                        from: previousRole,
                        to: member.role,
                    })
                },
                // A pending invitation reserves a seat (members + pending, unexpired
                // invitations may not exceed the paid seats).
                beforeCreateInvitation: async ({ organization }) => {
                    await assertInvitationSeatAvailable(organization.id)
                },
                afterCreateInvitation: async ({ invitation, inviter, organization }) => {
                    recordInvitationSent({
                        inviterId: inviter.id,
                        organizationId: organization.id,
                        email: invitation.email,
                        role: invitation.role,
                    })
                },
                beforeCancelInvitation: async ({ invitation }) => {
                    assertInvitationPending(invitation)
                },
                beforeDeleteOrganization: async ({ organization }) => {
                    // Cancel the team's Stripe subscription first (the delete fails
                    // if that can't be confirmed — the cascade would otherwise drop
                    // the only record of a still-billing subscription), then erase
                    // org-owned Drop blobs from R2 BEFORE the cascade removes the
                    // drop rows (afterDelete would lose the storage keys).
                    await prepareOrganizationDeletion(organization.id)
                },
            },
        }),
        // Must stay last: persists Set-Cookie from auth.api.* calls made in
        // server actions (e.g. the new session minted when 2FA is enabled).
        nextCookies(),
    ],

    session: {
        additionalFields: {
            twoFactorVerified: { type: "boolean", defaultValue: false, input: false },
        },
    },

    user: {
        // Self-service email change, two-step: the current address confirms,
        // then the new one verifies (lib/auth/email-change.ts). Unverified
        // accounts are refused in emailChangeBeforeHook, and
        // updateEmailWithoutVerification stays off, so no change skips a step.
        changeEmail: {
            enabled: true,
            sendChangeEmailConfirmation: async ({ user, newEmail, url }) => {
                await sendEmailChangeConfirmationEmail(user.email, newEmail, emailChangeLink(url, "confirmed"))
            },
        },
        additionalFields: {
            isAdmin: { type: "boolean", defaultValue: false, input: false },
            banned: { type: "boolean", defaultValue: false, input: false },
            banAliasCreation: { type: "boolean", defaultValue: false, input: false },
            banFileUpload: { type: "boolean", defaultValue: false, input: false },
        },
    },

    databaseHooks: {
        account: {
            create: {
                before: async (account) => {
                    if (await hasDeletionRequest(account.userId)) {
                        throw APIError.from("FORBIDDEN", {
                            message: ACCOUNT_DELETION_PENDING_MESSAGE,
                            code: "ACCOUNT_DELETION_PENDING",
                        })
                    }
                },
            },
        },
        session: {
            create: {
                before: async (session, context) => {
                    if (await hasDeletionRequest(session.userId)) {
                        // This endpoint is opened from an email and doesn't turn
                        // hook errors into a redirect, so it would show raw JSON.
                        if (context?.path === "/magic-link/verify") {
                            throw context.redirect(
                                new URL(
                                    "/login?error=ACCOUNT_DELETION_PENDING",
                                    publicEnv.NEXT_PUBLIC_APP_URL,
                                ).toString(),
                            )
                        }
                        throw APIError.from("FORBIDDEN", {
                            message: ACCOUNT_DELETION_PENDING_MESSAGE,
                            code: "ACCOUNT_DELETION_PENDING",
                        })
                    }
                },
            },
        },
        user: {
            create: {
                before: async (user) => {
                    // Rate limit sign-ups
                    const ipLimit = await rateLimit("loginRegister")
                    if (ipLimit) {
                        return false
                    }
                    const email = normalizeAuthEmail(user.email)
                    if (email) {
                        const emailLimit = await rateLimit("loginRegister", authRateLimitIdentifier("target", email))
                        if (emailLimit) {
                            return false
                        }
                    }
                    return undefined
                },
                after: async (user) => {
                    // Only users created already-verified (OAuth, magic link)
                    // are welcomed here; unverified email/password sign-ups get
                    // it from emailVerification.afterEmailVerification, so an
                    // unconfirmed (possibly mistyped/abusive) address is never mailed.
                    if (user.email && user.emailVerified) await sendWelcomeEmail(user.email, user.id)
                    // Product analytics: authoritative signup event (client-side
                    // registration_started only captures intent).
                    trackServerEvent(user.id, "user_signed_up", undefined)
                },
            },
            update: {
                // Backstop: an email may only change by committing the second
                // email-change link for exactly that address. Fails closed for
                // any other path (better-auth's one-step flows, future plugins).
                before: async (data, ctx) => {
                    if (data.email === undefined) return undefined
                    const change = await emailChangeOfRequest(ctx)
                    if (change?.stage !== "verify-new" || change.newEmail !== String(data.email).toLowerCase()) {
                        throw APIError.from("FORBIDDEN", {
                            message: "Email changes must be confirmed from both addresses.",
                            code: "EMAIL_CHANGE_NOT_ALLOWED",
                        })
                    }
                    return undefined
                },
                // Runs once per committed change (a replayed link never reaches the update).
                after: async (user, ctx) => {
                    const change = await emailChangeOfRequest(ctx)
                    if (change?.stage !== "verify-new" || user.email !== change.newEmail) return
                    await finalizeEmailChange({
                        userId: user.id,
                        previousEmail: change.currentEmail,
                        newEmail: change.newEmail,
                    })
                },
            },
        },
    },

    hooks: {
        // Brute-force protection applied to every entry into better-auth, including
        // direct HTTP requests to the [...all] handler AND in-process auth.api.*
        // calls (both dispatch through this before-hook). better-auth's built-in
        // limiter is disabled (rateLimit.enabled = false) and the Turnstile captcha
        // only covers /sign-in/magic-link, so these endpoints would otherwise be
        // unthrottled password / one-time-code oracles.
        before: createAuthMiddleware(async (ctx) => {
            const targetEmail = () => {
                const email = normalizeAuthEmail((ctx.body as { email?: unknown } | undefined)?.email)
                return email ? authRateLimitIdentifier("target", email) : null
            }

            const enforce = async (
                attempts: ReadonlyArray<readonly [type: Parameters<typeof rateLimit>[0], identifier?: string]>,
                code: string,
            ) => {
                const results = await Promise.all(
                    attempts.map(([type, identifier]) =>
                        identifier === undefined ? rateLimit(type) : rateLimit(type, identifier),
                    ),
                )
                // Prefer reporting an outage: a 503 means the limit could not be checked.
                const limited = results.find((r) => r && isRateLimitOutage(r)) ?? results.find(Boolean)
                if (limited) throw rateLimitedAuthError(limited, code)
            }

            const resolveSession = async () => ctx.context.session ?? (await getSessionFromCtx(ctx))
            await mcpOAuthBeforeHook(ctx, resolveSession)
            await organizationBeforeHook(ctx, resolveSession)
            const emailChange = await emailChangeBeforeHook(ctx, resolveSession, ctx.context.secret)

            // Each request mails the current inbox: bound it per account and per
            // requested address (the gates above already passed).
            if (ctx.path === "/change-email") {
                const session = await resolveSession()
                const target = normalizeAuthEmail((ctx.body as { newEmail?: unknown } | undefined)?.newEmail)
                const attempts: Array<readonly [type: Parameters<typeof rateLimit>[0], identifier?: string]> = []
                if (session?.user.id) attempts.push(["emailChange", authRateLimitIdentifier("actor", session.user.id)])
                if (target) attempts.push(["emailChange", authRateLimitIdentifier("target", target)])
                if (attempts.length > 0) await enforce(attempts, "EMAIL_CHANGE_RATE_LIMITED")
                return
            }

            // Every click on the first email-change link mails the new address.
            if (emailChange?.stage === "confirm-current") {
                await enforce(
                    [["emailResend", authRateLimitIdentifier("target", emailChange.newEmail)]],
                    "EMAIL_VERIFICATION_RATE_LIMITED",
                )
                return
            }

            // Credential sign-in: throttle by client IP and by submitted email
            // (mirrors the sign-up guard in databaseHooks.user.create).
            if (ctx.path === "/sign-in/email") {
                const target = targetEmail()
                await enforce(target ? [["signIn"], ["signIn", target]] : [["signIn"]], "SIGN_IN_RATE_LIMITED")
                return
            }

            // Magic links are login credentials delivered over email. Turnstile
            // remains required by the captcha plugin, and these Upstash buckets
            // additionally bound valid CAPTCHA submissions and mailbox flooding.
            if (ctx.path === "/sign-in/magic-link") {
                const target = targetEmail()
                await enforce(target ? [["signIn"], ["signIn", target]] : [["signIn"]], "MAGIC_LINK_RATE_LIMITED")
                return
            }

            // The public reset-request endpoint must receive the same IP and
            // per-mailbox protection as the server action that normally calls it.
            if (ctx.path === "/request-password-reset") {
                const target = targetEmail()
                await enforce(
                    target ? [["passwordReset"], ["passwordResetEmail", target]] : [["passwordReset"]],
                    "PASSWORD_RESET_RATE_LIMITED",
                )
                return
            }

            // Bound repeated token guesses and expensive password hashing. Never
            // key on (or log) the reset token itself.
            if (ctx.path === "/reset-password") {
                await enforce([["passwordReset"]], "PASSWORD_RESET_RATE_LIMITED")
                return
            }

            // Verification-email resend is public when there is no session, so it
            // needs both a network ceiling and a stable per-mailbox ceiling.
            if (ctx.path === "/send-verification-email") {
                const target = targetEmail()
                await enforce(
                    target ? [["emailResend"], ["emailResend", target]] : [["emailResend"]],
                    "EMAIL_VERIFICATION_RATE_LIMITED",
                )
                return
            }

            // Better Auth handles new invitations and resends through the same
            // endpoint (`resend: true`). Protect the source IP, authenticated
            // inviter, and recipient mailbox so none can independently send an
            // unbounded number of messages.
            if (ctx.path === "/organization/invite-member") {
                const session = ctx.context.session ?? (await getSessionFromCtx(ctx))
                const target = targetEmail()
                const actor = session?.user.id ? authRateLimitIdentifier("actor", session.user.id) : null
                const attempts: Array<readonly [type: Parameters<typeof rateLimit>[0], identifier?: string]> = [
                    ["orgInvite"],
                ]
                if (actor) attempts.push(["orgInvite", actor])
                if (target) attempts.push(["orgInvite", target])
                await enforce(attempts, "ORG_INVITE_RATE_LIMITED")
                return
            }

            // Keyed by account only: colleagues behind one office IP must not
            // share the budget.
            if (ctx.path === "/organization/create") {
                const session = await resolveSession()
                if (session?.user.id) {
                    await enforce(
                        [["orgCreate", authRateLimitIdentifier("actor", session.user.id)]],
                        "ORG_CREATE_RATE_LIMITED",
                    )
                }
                return
            }

            // 2FA verification: a per-IP ceiling that an attacker cannot reset by
            // rotating the pending-2FA cookie. Covers the direct REST endpoints and
            // the server-action path (actions/two-factor.ts calls auth.api.verifyTOTP).
            if (ctx.path === "/two-factor/verify-totp" || ctx.path === "/two-factor/verify-backup-code") {
                const limited = await rateLimit("twoFactorVerifyIp")
                if (limited) throw rateLimitedAuthError(limited, "TWO_FACTOR_RATE_LIMITED")
            }
        }),
        after: createAuthMiddleware(async (ctx) => {
            await twoFactorSessionAfterHook(ctx)
            await organizationAfterHook(ctx)
        }),
    },

    advanced: {
        ipAddress: {
            disableIpTracking: true,
        },
    },

    rateLimit: { enabled: false }, // We use our own Upstash rate limiting
})
