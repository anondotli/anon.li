import "server-only"

import { Prisma } from "@prisma/client"
import { headers } from "next/headers"
import type { z } from "zod"

import { generateRequestId, requestIdFromHeaders } from "@/lib/api/request-id"
import { requiresTwoFactorChallenge, orgRequiresTwoFactorSetup } from "@/lib/auth/access-policy"
import {
    isOrgScope,
    meetsMinRole,
    orgScope,
    personalScope,
    type OrgRole,
    type OrgScope,
    type OwnerScope,
} from "@/lib/auth/ownership"
import { getSession, type AppSession } from "@/lib/auth/session"
import { getAuthUserState, getOrganizationSuspension } from "@/lib/data/auth"
import { ApiError, UpgradeRequiredError, type UpgradeRequiredDetails } from "@/lib/errors"
import { isRateLimitOutage, rateLimit, type rateLimiters } from "@/lib/infra/rate-limit"
import { runWithRequestId } from "@/lib/infra/request-context"
import { logError } from "@/lib/logger"

export type ActionState<D = unknown> = {
    error?: string
    success?: boolean
    data?: D
    code?: string
    upgrade?: UpgradeRequiredDetails
}

/** Extra request context passed to secure/scoped action handlers. */
export type ActionContext = {
    /** The verified session (2FA gate, ban check, and rate limit already passed). */
    session: AppSession
}

type SecureActionOptions<T> = {
    schema?: z.ZodSchema<T>
    data?: unknown
    rateLimitKey?: keyof typeof rateLimiters
}

type AdminActionOptions<T> = {
    schema?: z.ZodSchema<T>
    data?: unknown
}

/**
 * Map a handler error to a user-facing ActionState. The app's typed ApiError
 * subclasses (ValidationError, ConflictError, ForbiddenError, NotFoundError,
 * UpgradeRequiredError, ...) carry deliberately user-facing messages; known
 * Prisma races map to generic text; anything else is logged and hidden.
 */
function actionErrorState(scope: string, error: unknown): ActionState<never> {
    if (error instanceof UpgradeRequiredError) {
        return {
            error: error.message,
            code: error.code,
            upgrade: error.details,
        }
    }
    if (error instanceof ApiError) {
        if (error.statusCode >= 500) {
            logError(scope, "Operation failed", error)
        }
        return error.code ? { error: error.message, code: error.code } : { error: error.message }
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
        if (error.code === "P2002") {
            return { error: "That already exists" }
        }
        if (error.code === "P2034") {
            return { error: "Please try again" }
        }
    }
    logError(scope, "Operation failed", error)
    return { error: "Operation failed" }
}

function rateLimitedActionMessage(limited: Response): string {
    return isRateLimitOutage(limited)
        ? "This is temporarily unavailable. Please try again shortly."
        : "Too many requests. Please try again later."
}

function parseActionData<T>(schema: z.ZodSchema<T> | undefined, data: unknown): { data: T } | { error: string } {
    if (schema) {
        const result = schema.safeParse(data)
        if (!result.success) {
            return { error: result.error.issues[0]?.message || "Validation failed" }
        }
        return { data: result.data }
    }
    return { data: data as T }
}

/**
 * Run an action inside the request context, so its log lines carry the id
 * proxy.ts assigned to the action's POST. Outside a request (tests, scripts)
 * `headers()` throws, and the action gets a fresh id instead; any Next.js
 * control-flow error resurfaces from the session lookup that runs next.
 */
async function inRequestContext<R>(run: () => Promise<R>): Promise<R> {
    return runWithRequestId(await actionRequestId(), run)
}

async function actionRequestId(): Promise<string> {
    try {
        return requestIdFromHeaders(await headers())
    } catch {
        return generateRequestId()
    }
}

export function runAdminAction<T = void, R = unknown>(
    options: AdminActionOptions<T>,
    handler: (validatedData: T, adminId: string) => Promise<R>,
): Promise<ActionState<R>> {
    return inRequestContext(() => executeAdminAction(options, handler))
}

async function executeAdminAction<T, R>(
    options: AdminActionOptions<T>,
    handler: (validatedData: T, adminId: string) => Promise<R>,
): Promise<ActionState<R>> {
    const session = await getSession()
    if (!session?.user?.id) {
        return { error: "Not authenticated" }
    }

    // Admin is 2FA-enforced: an admin must have 2FA enrolled AND verified for
    // this session, not merely "not mid-challenge".
    if (!session.user.twoFactorEnabled || requiresTwoFactorChallenge(session)) {
        return { error: "Two-factor authentication required" }
    }

    const user = await getAuthUserState(session.user.id)

    if (!user?.isAdmin || user.banned) {
        return { error: "Unauthorized" }
    }

    const parsed = parseActionData(options.schema, options.data)
    if ("error" in parsed) return { error: parsed.error }
    const validatedData = parsed.data

    try {
        const result = await handler(validatedData, user.id)
        return { success: true, data: result }
    } catch (error) {
        return actionErrorState("AdminAction", error)
    }
}

export function runSecureAction<T = void, R = unknown>(
    options: SecureActionOptions<T>,
    handler: (validatedData: T, userId: string, context: ActionContext) => Promise<R>,
): Promise<ActionState<R>> {
    return inRequestContext(() => executeSecureAction(options, handler))
}

async function executeSecureAction<T, R>(
    options: SecureActionOptions<T>,
    handler: (validatedData: T, userId: string, context: ActionContext) => Promise<R>,
): Promise<ActionState<R>> {
    const session = await getSession()
    if (!session?.user?.id) {
        return { error: "Not authenticated" }
    }

    if (requiresTwoFactorChallenge(session)) {
        return { error: "Two-factor authentication required" }
    }

    const userId = session.user.id

    const user = await getAuthUserState(userId)

    if (user?.banned) {
        return { error: "Account suspended" }
    }

    if (options.rateLimitKey) {
        const limited = await rateLimit(options.rateLimitKey, userId)
        if (limited) {
            return { error: rateLimitedActionMessage(limited) }
        }
    }

    const parsed = parseActionData(options.schema, options.data)
    if ("error" in parsed) return { error: parsed.error }
    const validatedData = parsed.data

    try {
        const result = await handler(validatedData, userId, { session })
        return { success: true, data: result ?? undefined }
    } catch (error) {
        return actionErrorState("SecureAction", error)
    }
}

type ScopedActionOptions<T> = {
    schema?: z.ZodSchema<T>
    data?: unknown
    rateLimitKey?: keyof typeof rateLimiters
    /** Require an active organization context (reject personal-context calls). */
    requireOrg?: boolean
    /** Minimum org role required (implies requireOrg). */
    minRole?: OrgRole
}

/**
 * Server-action wrapper for owned-resource operations that are org-aware.
 *
 * Resolves an OwnerScope from the session's active organization (set via the
 * org switcher) and passes it to the handler, so the same action transparently
 * targets personal or org-owned resources. Use this — not runSecureAction — for
 * actions touching aliases/recipients/domains/drops/forms/api-keys once those
 * resources are org-scoped (see lib/auth/ownership.ts).
 */
export function runScopedAction<T = void, R = unknown>(
    options: ScopedActionOptions<T>,
    handler: (validatedData: T, scope: OwnerScope, context: ActionContext) => Promise<R>,
): Promise<ActionState<R>> {
    return inRequestContext(() => executeScopedAction(options, handler))
}

async function executeScopedAction<T, R>(
    options: ScopedActionOptions<T>,
    handler: (validatedData: T, scope: OwnerScope, context: ActionContext) => Promise<R>,
): Promise<ActionState<R>> {
    const session = await getSession()
    if (!session?.user?.id) {
        return { error: "Not authenticated" }
    }

    if (requiresTwoFactorChallenge(session)) {
        return { error: "Two-factor authentication required" }
    }

    const userId = session.user.id

    const user = await getAuthUserState(userId)
    if (user?.banned) {
        return { error: "Account suspended" }
    }

    // Org-wide 2FA enforcement: if the active org requires 2FA and the user hasn't
    // enrolled it at all, block here (the enrolled-but-unverified case is already
    // covered by requiresTwoFactorChallenge above).
    if (orgRequiresTwoFactorSetup(session)) {
        return {
            error: "Your team requires two-factor authentication. Enable it in your security settings to continue.",
        }
    }

    // Build the owner scope from the active organization context on the session.
    const scope: OwnerScope =
        session.activeOrganizationId && session.activeOrgRole
            ? orgScope(userId, session.activeOrganizationId, session.activeOrgRole)
            : personalScope(userId)

    if ((options.requireOrg || options.minRole) && scope.organizationId === null) {
        return { error: "No active organization" }
    }
    if (options.minRole && !meetsMinRole(scope.role, options.minRole)) {
        return { error: "Insufficient organization role" }
    }

    // Staff suspension: a frozen org cannot perform org-scoped writes.
    if (scope.organizationId) {
        const { suspended } = await getOrganizationSuspension(scope.organizationId)
        if (suspended) {
            return { error: "This organization has been suspended. Please contact support." }
        }
    }

    if (options.rateLimitKey) {
        const limited = await rateLimit(options.rateLimitKey, userId)
        if (limited) {
            return { error: rateLimitedActionMessage(limited) }
        }
    }

    const parsed = parseActionData(options.schema, options.data)
    if ("error" in parsed) return { error: parsed.error }
    const validatedData = parsed.data

    try {
        const result = await handler(validatedData, scope, { session })
        return { success: true, data: result ?? undefined }
    } catch (error) {
        return actionErrorState("ScopedAction", error)
    }
}

/**
 * {@link runScopedAction} for actions that only make sense inside a team: it
 * rejects personal context and gives the handler a scope whose
 * organizationId is guaranteed.
 */
export function runOrgScopedAction<T = void, R = unknown>(
    options: Omit<ScopedActionOptions<T>, "requireOrg">,
    handler: (validatedData: T, scope: OrgScope, context: ActionContext) => Promise<R>,
): Promise<ActionState<R>> {
    return runScopedAction({ ...options, requireOrg: true }, (validatedData, scope, context) => {
        // requireOrg already rejected personal context; this only narrows the type.
        if (!isOrgScope(scope)) throw new Error("Organization context required")
        return handler(validatedData, scope, context)
    })
}
