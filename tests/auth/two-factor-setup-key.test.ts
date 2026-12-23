/**
 * The key shown for manual entry must be the one in the QR code, in the base32
 * form authenticator apps expect, and must produce the codes Better Auth
 * verifies against the secret it stored.
 */
import { base32 } from "@better-auth/utils/base32"
import { createOTP } from "@better-auth/utils/otp"
import { symmetricDecrypt } from "better-auth/crypto"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({ upsert: vi.fn(), toDataURL: vi.fn() }))

const AUTH_SECRET = vi.hoisted(() => {
    process.env.AUTH_SECRET = "test-auth-secret-of-at-least-32-characters"
    return process.env.AUTH_SECRET
})

vi.mock("@/lib/prisma", () => ({
    prisma: {
        twoFactor: { findUnique: vi.fn().mockResolvedValue(null), upsert: mocks.upsert },
        user: { findUnique: vi.fn().mockResolvedValue({ email: "me@example.com", twoFactorEnabled: false }) },
    },
}))
vi.mock("qrcode", () => ({ default: { toDataURL: mocks.toDataURL } }))

import { TwoFactorService } from "@/lib/services/two-factor"

describe("2FA setup key", () => {
    beforeEach(() => {
        vi.clearAllMocks()
        mocks.toDataURL.mockResolvedValue("data:image/png;base64,")
    })

    it("shows the QR code's base32 key, which yields the codes the server expects", async () => {
        const { secret } = await TwoFactorService.initiateSetup("user-1")

        expect(secret).toMatch(/^[A-Z2-7]+$/)
        const [uri] = mocks.toDataURL.mock.calls[0] as [string]
        expect(new URL(uri).searchParams.get("secret")).toBe(secret)

        // What the server verifies with: the stored value, decrypted, as raw bytes.
        const { create } = mocks.upsert.mock.calls[0]![0] as { create: { secret: string } }
        const stored = await symmetricDecrypt({ key: AUTH_SECRET, data: create.secret })
        const fromApp = new TextDecoder().decode(base32.decode(secret))
        expect(fromApp).toBe(stored)
        expect(await createOTP(fromApp).totp()).toBe(await createOTP(stored).totp())
    })
})
