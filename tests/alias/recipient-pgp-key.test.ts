/**
 * Which PGP keys a recipient may save. The mail server forwards unencrypted
 * when encrypting to a saved key fails, so a key that can't encrypt has to be
 * refused here. The post-quantum keys are the RFC 9980 test vectors (A.2.2,
 * A.3.2), which OpenPGP.js doesn't implement yet.
 */
import { readFileSync } from "node:fs"
import path from "node:path"

import * as openpgp from "openpgp"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({ getRecipientById: vi.fn(), recipientUpdateMany: vi.fn() }))

vi.mock("@/lib/prisma", () => ({
    prisma: { recipient: { updateMany: mocks.recipientUpdateMany } },
}))
vi.mock("@/lib/data/recipient", () => ({ getRecipientById: mocks.getRecipientById }))
vi.mock("@/lib/data/user", () => ({ getUserById: vi.fn().mockResolvedValue(null) }))

import { personalScope } from "@/lib/auth/ownership"
import { ValidationError } from "@/lib/errors"
import { RecipientService } from "@/lib/services/recipient"

const fixture = (name: string) => readFileSync(path.join(__dirname, "fixtures", name), "utf8")
const save = (publicKey: string) => RecipientService.setPgpKey(personalScope("user-1"), "rec-1", publicKey)

async function generate(options: Partial<openpgp.KeyOptions>): Promise<openpgp.PublicKey> {
    const { publicKey } = await openpgp.generateKey({
        type: "ecc",
        userIDs: [{ email: "me@example.com" }],
        ...options,
        format: "object",
    })
    return publicKey
}

async function expectRefused(publicKey: string, message: RegExp) {
    const error = await save(publicKey).then(
        () => null,
        (reason: unknown) => reason,
    )
    expect(error).toBeInstanceOf(ValidationError)
    expect((error as Error).message).toMatch(message)
    expect(mocks.recipientUpdateMany).not.toHaveBeenCalled()
}

describe("RecipientService.setPgpKey key validation", () => {
    beforeEach(() => {
        vi.clearAllMocks()
        mocks.recipientUpdateMany.mockResolvedValue({ count: 1 })
        mocks.getRecipientById.mockResolvedValue({
            id: "rec-1",
            email: "me@example.com",
            userId: "user-1",
            organizationId: null,
        })
    })

    it.each([
        ["ECC", { type: "ecc" as const }],
        ["v6 Curve25519", { type: "curve25519" as const, config: { v6Keys: true } }],
    ])("saves an ordinary %s key", async (_name, options) => {
        const key = await generate(options)
        await save(key.armor())
        expect(mocks.recipientUpdateMany).toHaveBeenCalledWith(
            expect.objectContaining({ data: expect.objectContaining({ pgpFingerprint: key.getFingerprint() }) }),
        )
    })

    it("says a post-quantum key isn't supported, rather than malformed", async () => {
        await expectRefused(fixture("rfc9980-a3-mldsa-mlkem.asc"), /isn't supported yet.*Curve25519/)
    })

    it("refuses a key whose only encryption subkey is post-quantum", async () => {
        // OpenPGP.js reads this one without complaint; it just can't encrypt to it.
        await expect(openpgp.readKey({ armoredKey: fixture("rfc9980-a2-ed25519-mlkem.asc") })).resolves.toBeTruthy()
        await expectRefused(fixture("rfc9980-a2-ed25519-mlkem.asc"), /isn't supported yet/)
    })

    it("refuses signing-only and expired keys", async () => {
        const signOnly = await generate({ subkeys: [{ sign: true }] })
        await expectRefused(signOnly.armor(), /can't be used for encryption/)

        const expired = await generate({ date: new Date("2020-01-01"), keyExpirationTime: 60 })
        await expectRefused(expired.armor(), /can't be used for encryption/)
    })

    it("still calls a damaged key invalid", async () => {
        await expectRefused(
            "-----BEGIN PGP PUBLIC KEY BLOCK-----\n\nabcd\n-----END PGP PUBLIC KEY BLOCK-----",
            /Invalid PGP key format/,
        )
    })
})
