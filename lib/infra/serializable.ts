import "server-only"

import { Prisma } from "@prisma/client"

import { ServiceUnavailableError } from "@/lib/errors"
import { prisma } from "@/lib/prisma"

const MAX_ATTEMPTS = 3
const MAX_RETRY_DELAY_MS = 50

/**
 * Whether PostgreSQL rolled the transaction back because of a concurrent one.
 * Prisma reports that as P2034 for a model query, wraps it in P2010 for a raw
 * query, and passes the bare driver error through when COMMIT itself fails.
 */
function isWriteConflict(error: unknown): boolean {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
        return error.code === "P2034" || isWriteConflict(error.meta?.driverAdapterError)
    }
    return (
        error instanceof Error &&
        error.name === "DriverAdapterError" &&
        (error.cause as { kind?: unknown } | undefined)?.kind === "TransactionWriteConflict"
    )
}

/**
 * Run a check-then-write (a limit, a duplicate) in a SERIALIZABLE transaction.
 * PostgreSQL aborts one of two such transactions that overlap, even for
 * unrelated users, so a conflict is retried. `run` may therefore execute more
 * than once: keep email and other outside effects out of it.
 */
export async function runSerializable<T>(run: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    for (let attempt = 1; ; attempt++) {
        try {
            return await prisma.$transaction(run, { isolationLevel: "Serializable" })
        } catch (error) {
            if (!isWriteConflict(error)) throw error
            if (attempt === MAX_ATTEMPTS) {
                throw new ServiceUnavailableError("The service is busy right now. Please try again.")
            }
            await new Promise((resolve) => setTimeout(resolve, Math.random() * MAX_RETRY_DELAY_MS))
        }
    }
}
