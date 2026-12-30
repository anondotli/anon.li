/**
 * A team form's key is wrapped to the current team key generation. Creating the
 * form must conflict with a rotation that is already waiting for the org row.
 */
import { beforeEach, describe, expect, it, vi } from "vitest"

const { prisma, tx } = vi.hoisted(() => {
    const transactionClient = {
        $queryRaw: vi.fn(),
        form: { count: vi.fn(), create: vi.fn() },
        formOwnerKey: { updateMany: vi.fn() },
    }
    return {
        tx: transactionClient,
        prisma: {
            form: { findUnique: vi.fn() },
            $transaction: vi.fn((callback: (client: typeof transactionClient) => unknown) =>
                callback(transactionClient),
            ),
        },
    }
})

vi.mock("@/lib/prisma", () => ({ prisma }))
vi.mock("@/lib/analytics/posthog.server", () => ({ trackServerEvent: vi.fn() }))
vi.mock("@/lib/services/form/entitlements", () => ({
    getFormOwnerEntitlements: vi.fn().mockResolvedValue({
        limits: { forms: 30, removeBranding: true, customKey: true, maxSubmissionFileSize: 1000 },
        tiers: { form: "pro", drop: "pro" },
        subscribed: true,
    }),
}))

import { orgScope } from "@/lib/auth/ownership"
import { FormService } from "@/lib/services/form/service"

const input = {
    title: "Intake",
    schema: {
        version: 1 as const,
        title: "Intake",
        notifyOnSubmission: true,
        displayMode: "classic" as const,
        submitButtonText: "Send",
        thankYouMessage: "Received.",
        fields: [{ id: "name", type: "short_text" as const, label: "Name", required: false }],
    },
    publicKey: "A".repeat(87),
    wrappedPrivateKey: "x".repeat(64),
    vaultGeneration: 0,
    orgKeyGeneration: 4,
}

beforeEach(() => {
    prisma.form.findUnique.mockResolvedValue(null)
    tx.$queryRaw.mockResolvedValue([{ orgKeyGeneration: 4 }])
    tx.form.count.mockResolvedValue(0)
    tx.form.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => data)
    tx.formOwnerKey.updateMany.mockResolvedValue({ count: 1 })
})

describe("FormService.createForm for a team", () => {
    it("writes the org row before storing the wrapped key, not just locks it", async () => {
        await FormService.createForm(orgScope("user-1", "org-1", "member"), input)

        const [strings, ...values] = tx.$queryRaw.mock.calls[0] as [TemplateStringsArray, ...unknown[]]
        const sql = strings.join("?").replace(/\s+/g, " ")
        expect(sql).toContain('UPDATE "organizations" SET "org_key_generation" = "org_key_generation" WHERE "id" = ?')
        expect(sql).toContain('RETURNING "org_key_generation" AS "orgKeyGeneration"')
        expect(values).toEqual(["org-1"])
        expect(tx.formOwnerKey.updateMany).toHaveBeenCalledWith(
            expect.objectContaining({ data: expect.objectContaining({ orgKeyGeneration: 4 }) }),
        )
    })

    it("refuses a key wrapped to an older team key", async () => {
        tx.$queryRaw.mockResolvedValue([{ orgKeyGeneration: 5 }])

        await expect(FormService.createForm(orgScope("user-1", "org-1", "member"), input)).rejects.toMatchObject({
            code: "ORG_KEY_GENERATION_MISMATCH",
        })
        expect(tx.form.create).not.toHaveBeenCalled()
    })
})
