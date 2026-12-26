/**
 * What better-auth answers over HTTP, through the real handler and config. A
 * magic-link session exists before 2FA is passed, so an endpoint that asks only
 * for a session, or for the account password, must not be reachable.
 */
import { describe, expect, it, vi } from "vitest"

vi.mock("@/lib/prisma", () => ({ prisma: {} }))

import { auth } from "@/lib/auth/server"

const ORIGIN = new URL(process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000").origin

async function call(method: string, path: string) {
    const response = await auth.handler(
        new Request(`${ORIGIN}/api/auth${path}`, {
            method,
            headers: { "content-type": "application/json", origin: ORIGIN },
            body: method === "POST" ? "{}" : undefined,
        }),
    )
    return response.status
}

describe("better-auth HTTP surface", () => {
    it.each([
        ["POST", "/two-factor/enable"],
        ["POST", "/two-factor/disable"],
        ["POST", "/two-factor/get-totp-uri"],
        ["POST", "/two-factor/generate-backup-codes"],
        ["POST", "/two-factor/send-otp"],
        ["POST", "/two-factor/verify-otp"],
        ["POST", "/update-user"],
        ["POST", "/update-session"],
        ["POST", "/change-password"],
        ["POST", "/link-social"],
        ["POST", "/unlink-account"],
        ["GET", "/list-accounts"],
        ["GET", "/account-info"],
        ["POST", "/get-access-token"],
        ["POST", "/refresh-token"],
        ["GET", "/list-sessions"],
        ["POST", "/revoke-session"],
        ["POST", "/revoke-sessions"],
        ["POST", "/revoke-other-sessions"],
    ])("%s %s does not exist", async (method, path) => {
        expect(await call(method, path)).toBe(404)
    })

    it.each([
        ["GET", "/get-session"],
        ["POST", "/two-factor/verify-totp"],
        ["POST", "/two-factor/verify-backup-code"],
        ["POST", "/organization/set-active"],
    ])("%s %s is still served", async (method, path) => {
        expect(await call(method, path)).not.toBe(404)
    })

    it("rejects password sign-ups", async () => {
        await expect(
            auth.api.signUpEmail({ body: { email: "new@example.com", password: "a-long-password", name: "New" } }),
        ).rejects.toMatchObject({ body: { code: "EMAIL_PASSWORD_SIGN_UP_DISABLED" } })
    })
})
