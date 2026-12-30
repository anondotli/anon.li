import { beforeEach, describe, expect, it, vi } from "vitest"

const getSession = vi.fn()
const verifyTOTP = vi.fn()
const verifyBackupCode = vi.fn()
const rateLimit = vi.fn()
const headers = vi.fn()
const cookies = vi.fn()
const sessionUpdate = vi.fn()
const twoFactorUpdateMany = vi.fn()
const revalidatePath = vi.fn()
const userSecurityFindUnique = vi.fn()
const twoFactorIsEnabled = vi.fn()
const twoFactorInitiateSetup = vi.fn()
const twoFactorDisable = vi.fn()
const twoFactorRegenerate = vi.fn()
const getAuthUserState = vi.fn()
// redirect() throws to unwind the action; mirror that so code after it can't run.
const redirect = vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT ${url}`)
})

vi.mock("@/lib/auth/session", () => ({
    getSession: vi.fn(),
}))

vi.mock("@/lib/auth/server", () => ({
    auth: {
        api: {
            getSession,
            verifyTOTP,
            verifyBackupCode,
        },
    },
}))

vi.mock("@/lib/infra/rate-limit", () => ({
    rateLimit,
    isRateLimitOutage: (limited: Response) => limited.status === 503,
}))

vi.mock("next/headers", () => ({
    headers,
    cookies,
}))

vi.mock("next/cache", () => ({
    revalidatePath,
}))

vi.mock("next/navigation", () => ({
    redirect,
}))

vi.mock("@/lib/prisma", () => ({
    prisma: {
        session: {
            update: sessionUpdate,
        },
        twoFactor: {
            updateMany: twoFactorUpdateMany,
        },
        userSecurity: {
            findUnique: userSecurityFindUnique,
        },
    },
}))

vi.mock("@/lib/services/two-factor", async (importOriginal) => {
    const { TwoFactorService } = await importOriginal<typeof import("@/lib/services/two-factor")>()
    return {
        TwoFactorService: {
            isEnabled: twoFactorIsEnabled,
            initiateSetup: twoFactorInitiateSetup,
            disable: twoFactorDisable,
            regenerateBackupCodes: twoFactorRegenerate,
            // Real implementations over the mocked prisma client above, so the
            // session/TOTP writes stay asserted at the query level.
            markSessionVerified: TwoFactorService.markSessionVerified,
            resetPendingVerification: TwoFactorService.resetPendingVerification,
        },
    }
})

vi.mock("@/lib/data/auth", () => ({
    getAuthUserState,
}))

function createCookieStore(cookieValue?: string) {
    return {
        get: vi.fn((name: string) => {
            if (name === "better-auth.two_factor" && cookieValue) {
                return { value: cookieValue }
            }
            return undefined
        }),
    }
}

// A successful verification never returns: it redirects from the server.
async function expectRedirect(result: Promise<unknown>, destination: string) {
    await expect(result).rejects.toThrow("NEXT_REDIRECT")
    expect(redirect).toHaveBeenCalledTimes(1)
    expect(redirect).toHaveBeenCalledWith(destination)
}

describe("verifyTwoFactorLogin", () => {
    beforeEach(() => {
        vi.clearAllMocks()
        headers.mockResolvedValue(new Headers({ cookie: "better-auth.two_factor=signed-pending-token" }))
        cookies.mockResolvedValue(createCookieStore("signed-pending-token"))
        rateLimit.mockResolvedValue(null)
        sessionUpdate.mockResolvedValue({ userId: "user-1" })
        userSecurityFindUnique.mockResolvedValue({ id: "security-1" })
        twoFactorIsEnabled.mockResolvedValue(true)
    })

    it("verifies a pending email/password 2FA login without an existing session", async () => {
        getSession.mockResolvedValue(null)
        verifyTOTP.mockResolvedValue({ token: "new-session-token" })

        const { verifyTwoFactorLogin } = await import("@/actions/two-factor")
        await expectRedirect(verifyTwoFactorLogin("123456", "totp"), "/dashboard/alias")
        // The pending-login path must NOT key a rate limit on the pending-2FA
        // cookie (attacker-rotatable → resets the bucket). The per-IP ceiling now
        // lives in the global before-hook (lib/auth/server.ts), which fires on the
        // verifyTOTP call — so the action itself does not call rateLimit here.
        expect(rateLimit).not.toHaveBeenCalled()
        expect(verifyTOTP).toHaveBeenCalledWith({
            body: { code: "123456" },
            headers: expect.any(Headers),
        })
        expect(sessionUpdate).toHaveBeenCalledWith({
            where: { token: "new-session-token" },
            data: { twoFactorVerified: true },
            select: { userId: true },
        })
        expect(userSecurityFindUnique).toHaveBeenCalledWith({
            where: { userId: "user-1" },
            select: { id: true },
        })
    })

    it("redirects to /setup when the user has no vault security record", async () => {
        getSession.mockResolvedValue(null)
        verifyTOTP.mockResolvedValue({ token: "new-session-token" })
        userSecurityFindUnique.mockResolvedValue(null)

        const { verifyTwoFactorLogin } = await import("@/actions/two-factor")
        await expectRedirect(verifyTwoFactorLogin("123456", "totp"), "/setup")
    })

    it("resumes a sanitized same-origin callbackUrl after verification", async () => {
        getSession.mockResolvedValue(null)
        verifyTOTP.mockResolvedValue({ token: "new-session-token" })

        const { verifyTwoFactorLogin } = await import("@/actions/two-factor")
        const consent = "/oauth/consent?consent_code=c1&client_id=x&scope=anon.li%3Aaliases"

        await expectRedirect(verifyTwoFactorLogin("123456", "totp", consent), consent)
    })

    it.each(["https://evil.example/dashboard", "//evil.example", "/admin", "/dashboard/../admin"])(
        "drops an unsafe callbackUrl %s and falls back to the dashboard",
        async (callbackUrl) => {
            getSession.mockResolvedValue(null)
            verifyTOTP.mockResolvedValue({ token: "new-session-token" })

            const { verifyTwoFactorLogin } = await import("@/actions/two-factor")
            await expectRedirect(verifyTwoFactorLogin("123456", "totp", callbackUrl), "/dashboard/alias")
        },
    )

    it("routes through /setup with the callbackUrl when the vault still needs setup", async () => {
        getSession.mockResolvedValue(null)
        verifyTOTP.mockResolvedValue({ token: "new-session-token" })
        userSecurityFindUnique.mockResolvedValue(null)

        const { verifyTwoFactorLogin } = await import("@/actions/two-factor")
        await expectRedirect(
            verifyTwoFactorLogin("123456", "totp", "/accept-invitation/inv_1"),
            `/setup?callbackUrl=${encodeURIComponent("/accept-invitation/inv_1")}`,
        )
    })

    it("keeps supporting unverified sessions from OAuth or magic-link flows", async () => {
        getSession.mockResolvedValue({
            session: { id: "session-1", token: "existing-session-token" },
            user: { id: "user-1", twoFactorEnabled: true },
        })
        verifyBackupCode.mockResolvedValue({ token: "existing-session-token" })

        const { verifyTwoFactorLogin } = await import("@/actions/two-factor")
        await expectRedirect(verifyTwoFactorLogin("ABCDE-12345678901", "backup"), "/dashboard/alias")
        expect(rateLimit).toHaveBeenCalledWith("twoFactorVerify", "user-1")
        expect(verifyBackupCode).toHaveBeenCalledWith({
            body: { code: "ABCDE-12345678901" },
            headers: expect.any(Headers),
        })
        expect(sessionUpdate).toHaveBeenCalledWith({
            where: { id: "session-1" },
            data: { twoFactorVerified: true },
            select: { userId: true },
        })
    })

    it("doesn't blame the user when the rate limiter itself is down", async () => {
        getSession.mockResolvedValue({
            session: { id: "session-1", token: "existing-session-token" },
            user: { id: "user-1", twoFactorEnabled: true },
        })
        rateLimit.mockResolvedValue(new Response(null, { status: 503 }))

        const { verifyTwoFactorLogin } = await import("@/actions/two-factor")

        await expect(verifyTwoFactorLogin("123456", "totp")).resolves.toEqual({
            error: "Verification is temporarily unavailable. Please try again shortly.",
        })
        expect(verifyTOTP).not.toHaveBeenCalled()
    })

    it("rejects existing sessions when 2FA is no longer enabled", async () => {
        getSession.mockResolvedValue({
            session: { id: "session-1", token: "existing-session-token" },
            user: { id: "user-1" },
        })
        twoFactorIsEnabled.mockResolvedValue(false)

        const { verifyTwoFactorLogin } = await import("@/actions/two-factor")
        const result = await verifyTwoFactorLogin("123456", "totp")

        expect(result).toEqual({ error: "2FA is not enabled" })
        expect(rateLimit).not.toHaveBeenCalled()
        expect(verifyTOTP).not.toHaveBeenCalled()
        expect(sessionUpdate).not.toHaveBeenCalled()
        expect(redirect).not.toHaveBeenCalled()
    })

    it("rejects missing sessions without a pending two-factor cookie", async () => {
        getSession.mockResolvedValue(null)
        cookies.mockResolvedValue(createCookieStore())

        const { verifyTwoFactorLogin } = await import("@/actions/two-factor")
        const result = await verifyTwoFactorLogin("123456", "totp")

        expect(result).toEqual({ error: "Not authenticated" })
        expect(verifyTOTP).not.toHaveBeenCalled()
        expect(sessionUpdate).not.toHaveBeenCalled()
        expect(redirect).not.toHaveBeenCalled()
    })

    it("returns the error without redirecting or verifying the session when the code is wrong", async () => {
        getSession.mockResolvedValue(null)
        const { APIError } = await import("@better-auth/core/error")
        verifyTOTP.mockRejectedValue(APIError.from("UNAUTHORIZED", { code: "INVALID_CODE", message: "Invalid code" }))

        const { verifyTwoFactorLogin } = await import("@/actions/two-factor")
        const result = await verifyTwoFactorLogin("123456", "totp")

        expect(result).toEqual({ error: "Invalid verification code" })
        expect(sessionUpdate).not.toHaveBeenCalled()
        expect(redirect).not.toHaveBeenCalled()
    })
})

describe("2FA management actions", () => {
    beforeEach(async () => {
        vi.clearAllMocks()
        headers.mockResolvedValue(new Headers())
        rateLimit.mockResolvedValue(null)
        const { getSession } = await import("@/lib/auth/session")
        vi.mocked(getSession).mockResolvedValue({
            user: { id: "user_1", twoFactorEnabled: true },
            twoFactorVerified: false,
        } as never)
        getAuthUserState.mockResolvedValue({ id: "user_1", banned: false })
    })

    it.each([
        ["initiateTwoFactorSetup", (m: typeof import("@/actions/two-factor")) => m.initiateTwoFactorSetup()],
        ["getTwoFactorStatus", (m: typeof import("@/actions/two-factor")) => m.getTwoFactorStatus()],
        [
            "verifyAndEnableTwoFactor",
            (m: typeof import("@/actions/two-factor")) => m.verifyAndEnableTwoFactor("123456"),
        ],
        ["disableTwoFactor", (m: typeof import("@/actions/two-factor")) => m.disableTwoFactor("123456")],
        ["regenerateBackupCodes", (m: typeof import("@/actions/two-factor")) => m.regenerateBackupCodes("123456")],
    ])("%s rejects a suspended account before touching 2FA state", async (_name, run) => {
        getAuthUserState.mockResolvedValue({ id: "user_1", banned: true })
        const actions = await import("@/actions/two-factor")

        await expect(run(actions)).resolves.toEqual({ error: "Account suspended" })
        expect(verifyTOTP).not.toHaveBeenCalled()
        expect(verifyBackupCode).not.toHaveBeenCalled()
        expect(twoFactorInitiateSetup).not.toHaveBeenCalled()
        expect(twoFactorDisable).not.toHaveBeenCalled()
        expect(twoFactorRegenerate).not.toHaveBeenCalled()
    })

    it.each([
        [429, "Too many verification attempts. Please wait 15 minutes and try again."],
        [503, "Verification is temporarily unavailable. Please try again shortly."],
    ])("explains a %i from the rate limiter and checks no code", async (status, error) => {
        rateLimit.mockResolvedValue(new Response(null, { status }))
        const actions = await import("@/actions/two-factor")

        await expect(actions.verifyAndEnableTwoFactor("123456")).resolves.toEqual({ error })
        await expect(actions.disableTwoFactor("123456")).resolves.toEqual({ error })
        await expect(actions.regenerateBackupCodes("123456")).resolves.toEqual({ error })
        expect(rateLimit).toHaveBeenCalledWith("twoFactorVerify", "user_1")
        expect(verifyTOTP).not.toHaveBeenCalled()
    })

    it("disables 2FA with a backup code when the input isn't a 6-digit TOTP", async () => {
        const { disableTwoFactor } = await import("@/actions/two-factor")

        await expect(disableTwoFactor(" abcde-fghijklmnop ")).resolves.toEqual({ success: true })
        expect(verifyBackupCode).toHaveBeenCalledWith(expect.objectContaining({ body: { code: "abcde-fghijklmnop" } }))
        expect(verifyTOTP).not.toHaveBeenCalled()
        expect(twoFactorDisable).toHaveBeenCalledWith("user_1")
    })

    it("resets a not-yet-enabled TOTP record to pending before verifying setup", async () => {
        const { getSession } = await import("@/lib/auth/session")
        vi.mocked(getSession).mockResolvedValue({
            user: { id: "user_1", twoFactorEnabled: false },
            twoFactorVerified: false,
        } as never)
        verifyTOTP.mockResolvedValue({})
        const { verifyAndEnableTwoFactor } = await import("@/actions/two-factor")

        await expect(verifyAndEnableTwoFactor("123 456")).resolves.toEqual({ success: true })
        expect(twoFactorUpdateMany).toHaveBeenCalledWith({
            where: { userId: "user_1" },
            data: { verified: false },
        })
        expect(verifyTOTP).toHaveBeenCalledWith({ body: { code: "123456" }, headers: expect.any(Headers) })
        expect(twoFactorUpdateMany.mock.invocationCallOrder[0]).toBeLessThan(verifyTOTP.mock.invocationCallOrder[0]!)
    })

    it("never returns an internal error message to the browser", async () => {
        twoFactorInitiateSetup.mockRejectedValue(new Error("connect ECONNREFUSED 10.0.0.5:5432"))
        const { initiateTwoFactorSetup } = await import("@/actions/two-factor")

        await expect(initiateTwoFactorSetup()).resolves.toEqual({ error: "Failed to initiate 2FA setup" })
    })

    it("maps an expired pending-2FA cookie to a sign-in-again message", async () => {
        const { APIError } = await import("@better-auth/core/error")
        verifyBackupCode.mockRejectedValue(
            APIError.from("UNAUTHORIZED", { code: "INVALID_TWO_FACTOR_COOKIE", message: "Invalid two factor cookie" }),
        )
        const { regenerateBackupCodes } = await import("@/actions/two-factor")

        await expect(regenerateBackupCodes("abcde-fghijklmnop")).resolves.toEqual({
            error: "Session expired. Please sign in again.",
        })
    })

    it("passes typed client errors through", async () => {
        const { ValidationError } = await import("@/lib/errors")
        twoFactorInitiateSetup.mockRejectedValue(new ValidationError("2FA is already enabled for this account"))
        const { initiateTwoFactorSetup } = await import("@/actions/two-factor")

        await expect(initiateTwoFactorSetup()).resolves.toEqual({ error: "2FA is already enabled for this account" })
    })
})
