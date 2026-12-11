import { signJWT } from "better-auth/crypto"
import { beforeEach, describe, expect, it, vi } from "vitest"

const domainFindFirst = vi.hoisted(() => vi.fn())
vi.mock("@/lib/prisma", () => ({ prisma: { domain: { findFirst: domainFindFirst } } }))

import {
    EMAIL_CHANGE_PATH,
    emailChangeLandingPath,
    emailChangeLink,
    readEmailChangeToken,
    validateNewAccountEmail,
} from "@/lib/auth/email-change"

const SECRET = "email-change-test-secret-with-plenty-of-entropy-123"

/** Mint a token the way better-auth's createEmailVerificationToken does. */
function token(payload: Record<string, unknown>, secret = SECRET, expiresIn = 3600) {
    return signJWT(payload, secret, expiresIn)
}

describe("readEmailChangeToken", () => {
    it("decodes the first link (to the current address)", async () => {
        const jwt = await token({
            email: "old@example.com",
            updateTo: "New@Example.com",
            requestType: "change-email-confirmation",
            userId: "user-1",
        })

        await expect(readEmailChangeToken(jwt, SECRET)).resolves.toEqual({
            stage: "confirm-current",
            userId: "user-1",
            currentEmail: "old@example.com",
            newEmail: "new@example.com",
        })
    })

    it("decodes the committing link (to the new address)", async () => {
        const jwt = await token({
            email: "old@example.com",
            updateTo: "new@example.com",
            requestType: "change-email-verification",
            userId: "user-1",
        })

        expect(await readEmailChangeToken(jwt, SECRET)).toMatchObject({ stage: "verify-new", userId: "user-1" })
    })

    it("marks better-auth's one-step and unbound change tokens unsupported", async () => {
        const legacy = await token({ email: "old@example.com", updateTo: "new@example.com", userId: "user-1" })
        const unbound = await token({
            email: "old@example.com",
            updateTo: "new@example.com",
            requestType: "change-email-verification",
        })

        expect(await readEmailChangeToken(legacy, SECRET)).toMatchObject({ stage: "unsupported" })
        expect(await readEmailChangeToken(unbound, SECRET)).toMatchObject({ stage: "unsupported" })
    })

    it("ignores ordinary verification tokens and anything it can't trust", async () => {
        const verification = await token({ email: "user@example.com", userId: "user-1" })
        const forged = await token(
            { email: "old@example.com", updateTo: "new@example.com", requestType: "change-email-verification" },
            "some-other-secret-that-is-also-long-enough-to-pass",
        )
        const expired = await token(
            {
                email: "old@example.com",
                updateTo: "new@example.com",
                requestType: "change-email-verification",
                userId: "user-1",
            },
            SECRET,
            -60,
        )

        expect(await readEmailChangeToken(verification, SECRET)).toBeNull()
        expect(await readEmailChangeToken(forged, SECRET)).toBeNull()
        expect(await readEmailChangeToken(expired, SECRET)).toBeNull()
        expect(await readEmailChangeToken("not-a-jwt", SECRET)).toBeNull()
        expect(await readEmailChangeToken(undefined, SECRET)).toBeNull()
        expect(await readEmailChangeToken(["a", "b"], SECRET)).toBeNull()
    })
})

describe("email-change links", () => {
    it("pins the callback to the landing page, whatever the client asked for", () => {
        const link = emailChangeLink(
            "https://anon.li/api/auth/verify-email?token=abc.def.ghi&callbackURL=https%3A%2F%2Fevil.example",
            "confirmed",
        )
        const url = new URL(link)

        expect(url.origin + url.pathname).toBe("https://anon.li/api/auth/verify-email")
        expect(url.searchParams.get("token")).toBe("abc.def.ghi")
        expect(url.searchParams.get("callbackURL")).toBe(`${EMAIL_CHANGE_PATH}?step=confirmed`)
    })

    it("builds landing paths for steps and errors", () => {
        expect(emailChangeLandingPath({ step: "complete" })).toBe("/email-change?step=complete")
        expect(emailChangeLandingPath({ error: "TOKEN_EXPIRED" })).toBe("/email-change?error=TOKEN_EXPIRED")
        expect(emailChangeLandingPath({})).toBe("/email-change")
    })
})

describe("validateNewAccountEmail", () => {
    beforeEach(() => {
        domainFindFirst.mockReset()
        domainFindFirst.mockResolvedValue(null)
    })

    it("accepts an ordinary address", async () => {
        await expect(validateNewAccountEmail("  me@proton.me ")).resolves.toBeNull()
        expect(domainFindFirst).toHaveBeenCalledWith({ where: { domain: "proton.me", verified: true } })
    })

    it("rejects malformed and over-long input", async () => {
        expect(await validateNewAccountEmail("not-an-email")).toMatch(/valid email/i)
        expect(await validateNewAccountEmail(42)).toMatch(/valid email/i)
        expect(await validateNewAccountEmail(`${"a".repeat(250)}@example.com`)).toMatch(/too long/i)
    })

    it("rejects addresses anon.li receives mail for", async () => {
        expect(await validateNewAccountEmail("shop@anon.li")).toMatch(/outside anon\.li/)

        domainFindFirst.mockResolvedValue({ id: "domain-1" })
        expect(await validateNewAccountEmail("me@my-verified-domain.com")).toMatch(/outside anon\.li/)
    })
})
