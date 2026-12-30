import "server-only"

import dns from "dns"
import util from "util"

const DNS_TIMEOUT_MS = 10_000

/** Answers that say the name or the record type does not exist. */
const ABSENT_CODES = new Set(["ENODATA", "ENOTFOUND", "ENODOMAIN"])

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
    return new Promise<T>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("DNS lookup timed out")), timeoutMs)
        promise.then(
            (value) => {
                clearTimeout(timer)
                resolve(value)
            },
            (error: unknown) => {
                clearTimeout(timer)
                reject(error)
            },
        )
    })
}

/**
 * Look records up, with an empty list when there are none. Timeouts and
 * resolver failures say nothing about the domain, so they reject: a caller must
 * not take away a domain's verification because of one.
 */
async function lookup<T>(records: Promise<T[]>): Promise<T[]> {
    try {
        return await withTimeout(records, DNS_TIMEOUT_MS)
    } catch (error) {
        if (ABSENT_CODES.has((error as NodeJS.ErrnoException).code ?? "")) return []
        throw error
    }
}

export const resolveMx = (domain: string) => lookup(util.promisify(dns.resolveMx)(domain))
export const resolveTxt = (domain: string) => lookup(util.promisify(dns.resolveTxt)(domain))
