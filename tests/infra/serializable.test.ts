import { Prisma } from "@prisma/client"
import { beforeEach, describe, expect, it, vi } from "vitest"

const transaction = vi.hoisted(() => vi.fn())
vi.mock("@/lib/prisma", () => ({ prisma: { $transaction: transaction } }))

import { ServiceUnavailableError } from "@/lib/errors"
import { runSerializable } from "@/lib/infra/serializable"

const requestError = (code: string, meta?: Record<string, unknown>) =>
    new Prisma.PrismaClientKnownRequestError("failed", { code, clientVersion: "test", meta })

/** What the pg driver adapter throws for SQLSTATE 40001 and 40P01. */
const driverError = (kind = "TransactionWriteConflict") =>
    Object.assign(new Error(kind, { cause: { kind } }), { name: "DriverAdapterError" })

describe("runSerializable", () => {
    beforeEach(() => vi.resetAllMocks())

    it("runs the work in a serializable transaction", async () => {
        const run = vi.fn()
        transaction.mockResolvedValue("done")

        await expect(runSerializable(run)).resolves.toBe("done")
        expect(transaction).toHaveBeenCalledWith(run, { isolationLevel: "Serializable" })
    })

    it.each([
        ["a model query", requestError("P2034")],
        ["a raw query", requestError("P2010", { driverAdapterError: driverError() })],
        ["COMMIT", driverError()],
    ])("retries a write conflict reported by %s", async (_source, conflict) => {
        transaction.mockRejectedValueOnce(conflict).mockResolvedValue("done")

        await expect(runSerializable(vi.fn())).resolves.toBe("done")
        expect(transaction).toHaveBeenCalledTimes(2)
    })

    it("answers 503 after three conflicts", async () => {
        transaction.mockRejectedValue(requestError("P2034"))

        await expect(runSerializable(vi.fn())).rejects.toBeInstanceOf(ServiceUnavailableError)
        expect(transaction).toHaveBeenCalledTimes(3)
    })

    it.each([
        ["a unique violation", requestError("P2002")],
        ["another raw query error", requestError("P2010", { driverAdapterError: driverError("GenericJs") })],
        ["an error thrown by the work", new Error("limit reached")],
    ])("passes %s through without a retry", async (_name, error) => {
        transaction.mockRejectedValue(error)

        await expect(runSerializable(vi.fn())).rejects.toBe(error)
        expect(transaction).toHaveBeenCalledTimes(1)
    })
})
