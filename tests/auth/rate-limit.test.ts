import { signJWT } from "better-auth/crypto"
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

interface AuthHookSession {
    user: { id: string }
}

interface AuthHookContext {
    path: string
    body?: unknown
    context: { session: AuthHookSession | null }
}

type AuthBeforeHook = (ctx: AuthHookContext) => Promise<void>

const harness = vi.hoisted(() => ({
    authSecret: "auth-rate-limit-test-secret-with-sufficient-entropy",
    authOptions: null as unknown,
    mcpOptions: null as unknown,
    currentEndpointContext: vi.fn((): unknown => undefined),
    finalizeEmailChange: vi.fn(async (_change: unknown) => {}),
    getSessionFromCtx: vi.fn(async (): Promise<{ user: { id: string } } | null> => null),
    rateLimit: vi.fn(async (_type: string, _identifier?: string): Promise<Response | null> => null),
}))

vi.mock("better-auth", () => ({
    betterAuth: vi.fn((options: unknown) => {
        harness.authOptions = options
        return { api: {}, handler: vi.fn(), $context: Promise.resolve({ secret: harness.authSecret }) }
    }),
}))

vi.mock("better-auth/adapters/prisma", () => ({
    prismaAdapter: vi.fn(() => ({})),
}))

vi.mock("better-auth/plugins", () => ({
    captcha: vi.fn(() => ({ id: "captcha" })),
    magicLink: vi.fn(() => ({ id: "magic-link" })),
    jwt: vi.fn(() => ({ id: "jwt" })),
    organization: vi.fn(() => ({ id: "organization" })),
    twoFactor: vi.fn(() => ({ id: "two-factor" })),
}))

vi.mock("better-auth/next-js", () => ({
    nextCookies: vi.fn(() => ({ id: "next-cookies" })),
}))

vi.mock("@better-auth/mcp", () => ({
    mcp: vi.fn((options: unknown) => {
        harness.mcpOptions = options
        return { id: "mcp" }
    }),
}))

vi.mock("@better-auth/cimd", () => ({
    cimd: vi.fn(() => ({ id: "cimd" })),
}))

vi.mock("@better-auth/cimd/node", () => ({
    fetchClientMetadataResource: vi.fn(),
}))

vi.mock("better-auth/api", () => ({
    createAuthMiddleware: vi.fn((handler: unknown) => handler),
    getSessionFromCtx: harness.getSessionFromCtx,
}))

vi.mock("@/lib/infra/rate-limit", () => ({
    rateLimit: harness.rateLimit,
    rateLimiters: {},
    isRateLimitOutage: (limited: Response) => limited.status === 503,
}))

vi.mock("@/lib/prisma", () => ({ prisma: {} }))
vi.mock("@better-auth/core/context", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@better-auth/core/context")>()),
    tryGetCurrentAuthEndpointContext: harness.currentEndpointContext,
}))
vi.mock("@/lib/services/account-email", () => ({ finalizeEmailChange: harness.finalizeEmailChange }))
vi.mock("@/lib/email/send", () => ({
    sendAccountVerificationEmail: vi.fn(),
    sendEmailChangeConfirmationEmail: vi.fn(),
    sendEmailChangeVerificationEmail: vi.fn(),
    sendMagicLinkEmail: vi.fn(),
    sendOrganizationInvitationEmail: vi.fn(),
    sendPasswordResetEmail: vi.fn(),
    sendWelcomeEmail: vi.fn(),
}))
vi.mock("@/lib/auth/permissions", () => ({ ac: {}, roles: {} }))
vi.mock("@/lib/org/seats", () => ({ getOrgSeatLimit: vi.fn(() => 10) }))
vi.mock("@/lib/validations/organization", () => ({
    validateOrganizationName: vi.fn((name: string) => ({ name })),
}))
vi.mock("@/lib/services/audit", () => ({
    recordInvitationSent: vi.fn(),
    recordMemberAdded: vi.fn(),
    recordMemberRemoved: vi.fn(),
    recordMemberRoleChanged: vi.fn(),
}))
vi.mock("@/lib/mcp/oauth-metadata", () => ({
    MCP_OAUTH_SCOPES: ["anon.li:aliases"],
    getMcpIssuer: () => "https://anon.li",
    getMcpResource: () => "https://anon.li/api/mcp",
}))
vi.mock("@/lib/auth/hooks", async (importOriginal) => ({
    rateLimitedAuthError: (await importOriginal<typeof import("@/lib/auth/hooks")>()).rateLimitedAuthError,
    emailChangeBeforeHook: vi.fn(async (): Promise<unknown> => null),
    mcpOAuthBeforeHook: vi.fn(async () => {}),
    organizationBeforeHook: vi.fn(async () => {}),
    organizationAfterHook: vi.fn(async () => {}),
    twoFactorSessionAfterHook: vi.fn(async () => {}),
    revokeOrganizationMemberAccess: vi.fn(async () => {}),
}))
vi.mock("@/lib/vault/personal-purge", () => ({
    purgePersonalVaultKeysOps: vi.fn(() => []),
}))

function beforeHook(): AuthBeforeHook {
    const options = harness.authOptions as { hooks?: { before?: AuthBeforeHook } }
    if (!options.hooks?.before) throw new Error("Auth before hook was not configured")
    return options.hooks.before
}

function hookContext(path: string, body?: unknown): AuthHookContext {
    return { path, body, context: { session: null } }
}

function limiterCalls(): Array<[type: string, identifier?: string]> {
    return harness.rateLimit.mock.calls as Array<[type: string, identifier?: string]>
}

function identifierWithPrefix(type: string, prefix: string): string {
    const identifier = limiterCalls()
        .filter(([calledType]) => calledType === type)
        .map(([, calledIdentifier]) => calledIdentifier)
        .find((value): value is string => typeof value === "string" && value.startsWith(prefix))

    if (!identifier) throw new Error(`No ${prefix} identifier found for ${type}`)
    return identifier
}

describe("Better Auth endpoint rate limiting", () => {
    beforeAll(async () => {
        process.env.AUTH_SECRET = harness.authSecret
        await import("@/lib/auth/server")
    })

    beforeEach(() => {
        harness.rateLimit.mockReset()
        harness.rateLimit.mockResolvedValue(null)
        harness.getSessionFromCtx.mockReset()
        harness.getSessionFromCtx.mockResolvedValue(null)
    })

    it("keys direct password-reset requests by IP and normalized opaque target", async () => {
        await beforeHook()(
            hookContext("/request-password-reset", {
                email: " User@Example.COM ",
            }),
        )

        expect(harness.rateLimit).toHaveBeenCalledWith("passwordReset")
        const firstTarget = identifierWithPrefix("passwordResetEmail", "target:")
        expect(firstTarget).toMatch(/^target:[a-f0-9]{64}$/)
        expect(firstTarget).not.toContain("user@example.com")

        harness.rateLimit.mockClear()
        await beforeHook()(
            hookContext("/request-password-reset", {
                email: "user@example.com",
            }),
        )

        expect(identifierWithPrefix("passwordResetEmail", "target:")).toBe(firstTarget)
    })

    it("rejects direct reset requests and reset submissions when the IP bucket is exhausted", async () => {
        harness.rateLimit.mockImplementation(async (type) =>
            type === "passwordReset" ? new Response(null, { status: 429 }) : null,
        )

        await expect(
            beforeHook()(
                hookContext("/request-password-reset", {
                    email: "user@example.com",
                }),
            ),
        ).rejects.toMatchObject({
            statusCode: 429,
            body: { code: "PASSWORD_RESET_RATE_LIMITED" },
        })
        expect(harness.rateLimit).toHaveBeenCalledWith("passwordResetEmail", expect.stringMatching(/^target:/))

        harness.rateLimit.mockClear()
        await expect(
            beforeHook()(
                hookContext("/reset-password", {
                    token: "never-use-reset-tokens-as-limiter-identifiers",
                    newPassword: "correct horse battery staple",
                }),
            ),
        ).rejects.toMatchObject({
            statusCode: 429,
            body: { code: "PASSWORD_RESET_RATE_LIMITED" },
        })
        expect(limiterCalls()).toEqual([["passwordReset"]])
    })

    it("limits verification resends by IP and normalized target without exposing the email", async () => {
        harness.rateLimit.mockImplementation(async (type, identifier) =>
            type === "emailResend" && identifier?.startsWith("target:") ? new Response(null, { status: 429 }) : null,
        )

        await expect(
            beforeHook()(
                hookContext("/send-verification-email", {
                    email: " Verify.Me@Example.com ",
                }),
            ),
        ).rejects.toMatchObject({
            statusCode: 429,
            body: { code: "EMAIL_VERIFICATION_RATE_LIMITED" },
        })

        expect(harness.rateLimit).toHaveBeenCalledWith("emailResend")
        const target = identifierWithPrefix("emailResend", "target:")
        expect(target).not.toContain("verify.me@example.com")
    })

    it("limits organization invitation resends by IP, authenticated actor, and target", async () => {
        harness.getSessionFromCtx.mockResolvedValue({ user: { id: "inviter-user-id" } })
        harness.rateLimit.mockImplementation(async (type, identifier) =>
            type === "orgInvite" && identifier?.startsWith("actor:") ? new Response(null, { status: 429 }) : null,
        )

        await expect(
            beforeHook()(
                hookContext("/organization/invite-member", {
                    email: " Invitee@Example.com ",
                    role: "member",
                    resend: true,
                }),
            ),
        ).rejects.toMatchObject({
            statusCode: 429,
            body: { code: "ORG_INVITE_RATE_LIMITED" },
        })

        expect(harness.getSessionFromCtx).toHaveBeenCalledOnce()
        expect(harness.rateLimit).toHaveBeenCalledWith("orgInvite")
        const actor = identifierWithPrefix("orgInvite", "actor:")
        const target = identifierWithPrefix("orgInvite", "target:")
        expect(actor).not.toContain("inviter-user-id")
        expect(target).not.toContain("invitee@example.com")
    })

    it("limits team creation per account, without exposing the account id", async () => {
        harness.getSessionFromCtx.mockResolvedValue({ user: { id: "creator-user-id" } })
        harness.rateLimit.mockImplementation(async (type) =>
            type === "orgCreate" ? new Response(null, { status: 429 }) : null,
        )

        await expect(
            beforeHook()(hookContext("/organization/create", { name: "Acme", slug: "acme" })),
        ).rejects.toMatchObject({
            statusCode: 429,
            body: { code: "ORG_CREATE_RATE_LIMITED" },
        })

        expect(harness.rateLimit).toHaveBeenCalledOnce()
        expect(identifierWithPrefix("orgCreate", "actor:")).not.toContain("creator-user-id")
    })

    it("registers nextCookies() as the last plugin and the MCP provider with CIMD", () => {
        const options = harness.authOptions as { plugins: Array<{ id: string }> }
        const ids = options.plugins.map((plugin) => plugin.id)
        expect(ids.at(-1)).toBe("next-cookies")
        expect(ids).toEqual(expect.arrayContaining(["jwt", "mcp", "cimd"]))
    })

    it("configures the MCP OAuth provider for the canonical resource with DCR kept open", () => {
        expect(harness.mcpOptions).toEqual(
            expect.objectContaining({
                resource: "https://anon.li/api/mcp",
                consentPage: "/oauth/consent",
                loginPage: "/oauth/consent",
                allowDynamicClientRegistration: true,
                allowUnauthenticatedClientRegistration: true,
                enforcePerClientResources: false,
                grantTypes: ["authorization_code", "refresh_token"],
            }),
        )
    })

    it("runs the OAuth, organization and email-change guards on every request", async () => {
        const hooks = await import("@/lib/auth/hooks")
        const ctx = hookContext("/oauth2/consent", { accept: true })
        await beforeHook()(ctx)
        expect(hooks.mcpOAuthBeforeHook).toHaveBeenCalledWith(ctx, expect.any(Function))
        expect(hooks.organizationBeforeHook).toHaveBeenCalledWith(ctx, expect.any(Function))
        expect(hooks.emailChangeBeforeHook).toHaveBeenCalledWith(ctx, expect.any(Function), undefined)
    })

    it("limits email-change requests per account and per requested address, without exposing either", async () => {
        harness.getSessionFromCtx.mockResolvedValue({ user: { id: "changer-user-id" } })
        harness.rateLimit.mockImplementation(async (type, identifier) =>
            type === "emailChange" && identifier?.startsWith("target:") ? new Response(null, { status: 429 }) : null,
        )

        await expect(
            beforeHook()(hookContext("/change-email", { newEmail: " New.Address@Example.com " })),
        ).rejects.toMatchObject({
            statusCode: 429,
            body: { code: "EMAIL_CHANGE_RATE_LIMITED" },
        })

        const actor = identifierWithPrefix("emailChange", "actor:")
        const target = identifierWithPrefix("emailChange", "target:")
        expect(actor).not.toContain("changer-user-id")
        expect(target).not.toContain("new.address@example.com")
    })

    it("bounds how often the first email-change link can mail the new address", async () => {
        const hooks = await import("@/lib/auth/hooks")
        vi.mocked(hooks.emailChangeBeforeHook).mockResolvedValueOnce({
            stage: "confirm-current",
            userId: "user-1",
            currentEmail: "old@example.com",
            newEmail: "new@example.com",
        })
        harness.rateLimit.mockResolvedValue(new Response(null, { status: 429 }))

        await expect(beforeHook()(hookContext("/verify-email"))).rejects.toMatchObject({
            statusCode: 429,
            body: { code: "EMAIL_VERIFICATION_RATE_LIMITED" },
        })
        expect(limiterCalls()).toEqual([["emailResend", expect.stringMatching(/^target:[a-f0-9]{64}$/)]])
    })

    it("keeps password, magic-link, and 2FA sign-in guards active", async () => {
        await beforeHook()(hookContext("/sign-in/email", { email: "user@example.com" }))
        expect(harness.rateLimit).toHaveBeenCalledWith("signIn")
        expect(harness.rateLimit).toHaveBeenCalledWith("signIn", expect.stringMatching(/^target:[a-f0-9]{64}$/))

        harness.rateLimit.mockClear()
        await beforeHook()(hookContext("/sign-in/magic-link", { email: "user@example.com" }))
        expect(harness.rateLimit).toHaveBeenCalledWith("signIn")
        expect(identifierWithPrefix("signIn", "target:")).toMatch(/^target:[a-f0-9]{64}$/)

        harness.rateLimit.mockReset()
        harness.rateLimit.mockResolvedValue(new Response(null, { status: 429 }))
        await expect(beforeHook()(hookContext("/two-factor/verify-totp", { code: "123456" }))).rejects.toMatchObject({
            statusCode: 429,
            body: { code: "TWO_FACTOR_RATE_LIMITED" },
        })
        expect(limiterCalls()).toEqual([["twoFactorVerifyIp"]])
    })

    it("reports a fail-closed limiter outage as 503, not as too many attempts", async () => {
        harness.rateLimit.mockReset()
        // Per-IP bucket fine, per-mailbox bucket unreachable: the outage wins.
        harness.rateLimit
            .mockResolvedValueOnce(new Response(null, { status: 429 }))
            .mockResolvedValueOnce(new Response(null, { status: 503 }))
        await expect(
            beforeHook()(hookContext("/sign-in/magic-link", { email: "user@example.com" })),
        ).rejects.toMatchObject({
            statusCode: 503,
            body: { code: "AUTH_TEMPORARILY_UNAVAILABLE" },
        })

        harness.rateLimit.mockReset()
        harness.rateLimit.mockResolvedValue(new Response(null, { status: 503 }))
        await expect(beforeHook()(hookContext("/two-factor/verify-totp", { code: "123456" }))).rejects.toMatchObject({
            statusCode: 503,
            body: { code: "AUTH_TEMPORARILY_UNAVAILABLE" },
        })
    })
})

describe("welcome email timing", () => {
    type WelcomeUser = { id: string; email: string; emailVerified: boolean }
    const options = () =>
        harness.authOptions as {
            databaseHooks: { user: { create: { after: (user: WelcomeUser) => Promise<void> } } }
            emailVerification: { afterEmailVerification: (user: WelcomeUser) => Promise<void> }
        }

    beforeEach(async () => {
        const resend = await import("@/lib/email/send")
        vi.mocked(resend.sendWelcomeEmail).mockClear()
    })

    it("does not welcome an unverified email/password sign-up at creation", async () => {
        const resend = await import("@/lib/email/send")
        await options().databaseHooks.user.create.after({ id: "u1", email: "new@example.com", emailVerified: false })
        expect(resend.sendWelcomeEmail).not.toHaveBeenCalled()
    })

    it("welcomes an already-verified (OAuth / magic-link) user at creation", async () => {
        const resend = await import("@/lib/email/send")
        await options().databaseHooks.user.create.after({ id: "u2", email: "oauth@example.com", emailVerified: true })
        expect(resend.sendWelcomeEmail).toHaveBeenCalledWith("oauth@example.com", "u2")
    })

    it("welcomes an email/password user once they verify their address", async () => {
        const resend = await import("@/lib/email/send")
        await options().emailVerification.afterEmailVerification({
            id: "u1",
            email: "new@example.com",
            emailVerified: true,
        })
        expect(resend.sendWelcomeEmail).toHaveBeenCalledWith("new@example.com", "u1")
    })
})

describe("email change wiring", () => {
    type ChangeUser = { id: string; email: string; emailVerified: boolean }
    type UpdateCtx = { path?: string; query?: unknown; context: { secret: string } } | null
    const options = () =>
        harness.authOptions as {
            user: {
                changeEmail: {
                    enabled: boolean
                    updateEmailWithoutVerification?: boolean
                    sendChangeEmailConfirmation: (data: {
                        user: ChangeUser
                        newEmail: string
                        url: string
                    }) => Promise<void>
                }
            }
            emailVerification: {
                expiresIn: number
                sendVerificationEmail: (data: { user: ChangeUser; url: string; token: string }) => Promise<void>
                afterEmailVerification: (user: ChangeUser) => Promise<void>
            }
            databaseHooks: {
                user: {
                    update: {
                        before: (data: Record<string, unknown>, ctx: UpdateCtx) => Promise<unknown>
                        after: (user: ChangeUser, ctx: UpdateCtx) => Promise<void>
                    }
                }
            }
        }

    function changeToken(requestType: string, updateTo = "new@example.com") {
        return signJWT({ email: "old@example.com", updateTo, userId: "user-1", requestType }, harness.authSecret, 3600)
    }

    function verifyEmailCtx(token: string): UpdateCtx {
        return { path: "/verify-email", query: { token }, context: { secret: harness.authSecret } }
    }

    const user: ChangeUser = { id: "user-1", email: "new@example.com", emailVerified: true }

    beforeEach(async () => {
        const resend = await import("@/lib/email/send")
        vi.mocked(resend.sendWelcomeEmail).mockClear()
        vi.mocked(resend.sendAccountVerificationEmail).mockClear()
        vi.mocked(resend.sendEmailChangeConfirmationEmail).mockClear()
        vi.mocked(resend.sendEmailChangeVerificationEmail).mockClear()
        harness.finalizeEmailChange.mockClear()
        harness.currentEndpointContext.mockReset()
    })

    it("enables only the two-step change, with one-hour links", () => {
        expect(options().user.changeEmail.enabled).toBe(true)
        expect(options().user.changeEmail.updateEmailWithoutVerification).toBeFalsy()
        expect(options().emailVerification.expiresIn).toBe(3600)
    })

    it("mails the confirmation to the current address, landing on the email-change page", async () => {
        const resend = await import("@/lib/email/send")
        await options().user.changeEmail.sendChangeEmailConfirmation({
            user: { id: "user-1", email: "old@example.com", emailVerified: true },
            newEmail: "new@example.com",
            url: "https://anon.li/api/auth/verify-email?token=t1&callbackURL=%2Fdashboard",
        })

        const [to, newEmail, link] = vi.mocked(resend.sendEmailChangeConfirmationEmail).mock.calls[0]!
        expect([to, newEmail]).toEqual(["old@example.com", "new@example.com"])
        expect(new URL(link).searchParams.get("callbackURL")).toBe("/email-change?step=confirmed")
    })

    it("words the second link as an email change, and leaves ordinary verification alone", async () => {
        const resend = await import("@/lib/email/send")
        const url = "https://anon.li/api/auth/verify-email?token=t2&callbackURL=%2Femail-change%3Fstep%3Dconfirmed"

        await options().emailVerification.sendVerificationEmail({
            user,
            url,
            token: await changeToken("change-email-verification"),
        })
        const [to, link] = vi.mocked(resend.sendEmailChangeVerificationEmail).mock.calls[0]!
        expect(to).toBe("new@example.com")
        expect(new URL(link).searchParams.get("callbackURL")).toBe("/email-change?step=complete")
        expect(resend.sendAccountVerificationEmail).not.toHaveBeenCalled()

        const signUpToken = await signJWT({ email: "fresh@example.com", userId: "user-2" }, harness.authSecret, 3600)
        await options().emailVerification.sendVerificationEmail({
            user: { id: "user-2", email: "fresh@example.com", emailVerified: false },
            url: "https://anon.li/api/auth/verify-email?token=x",
            token: signUpToken,
        })
        expect(resend.sendAccountVerificationEmail).toHaveBeenCalledWith(
            "fresh@example.com",
            "https://anon.li/api/auth/verify-email?token=x",
        )
    })

    it("does not send a welcome email when an email change commits", async () => {
        const resend = await import("@/lib/email/send")
        harness.currentEndpointContext.mockReturnValue(verifyEmailCtx(await changeToken("change-email-verification")))

        await options().emailVerification.afterEmailVerification(user)

        expect(resend.sendWelcomeEmail).not.toHaveBeenCalled()
    })

    it("only lets an email land through the committing link for exactly that address", async () => {
        const update = options().databaseHooks.user.update
        const commit = verifyEmailCtx(await changeToken("change-email-verification"))

        await expect(update.before({ email: "new@example.com" }, commit)).resolves.toBeUndefined()
        await expect(update.before({ name: "Renamed" }, null)).resolves.toBeUndefined()

        for (const [data, ctx] of [
            [{ email: "other@example.com" }, commit],
            [{ email: "new@example.com" }, verifyEmailCtx(await changeToken("change-email-confirmation"))],
            [{ email: "new@example.com" }, { ...commit!, path: "/change-email" }],
            [{ email: "new@example.com" }, null],
        ] as const) {
            await expect(update.before(data, ctx)).rejects.toMatchObject({
                statusCode: 403,
                body: { code: "EMAIL_CHANGE_NOT_ALLOWED" },
            })
        }
    })

    it("runs the follow-up work once the change has committed", async () => {
        const update = options().databaseHooks.user.update
        const commit = verifyEmailCtx(await changeToken("change-email-verification"))

        await update.after(user, commit)
        expect(harness.finalizeEmailChange).toHaveBeenCalledWith({
            userId: "user-1",
            previousEmail: "old@example.com",
            newEmail: "new@example.com",
        })

        harness.finalizeEmailChange.mockClear()
        await update.after({ ...user, email: "old@example.com" }, commit)
        await update.after(user, { path: "/update-user", context: { secret: harness.authSecret } })
        await update.after(user, null)
        expect(harness.finalizeEmailChange).not.toHaveBeenCalled()
    })
})
