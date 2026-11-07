import "server-only"

import { getRedis } from "@/lib/infra/redis"

/** A claim expires so a crashed handler's event is retried by the provider. */
const CLAIM_TTL_SECONDS = 5 * 60
/** Processed markers outlive every provider's retry window. */
const PROCESSED_TTL_SECONDS = 7 * 24 * 60 * 60

/**
 * At-most-once processing for provider webhooks, keyed in Redis under
 * `<prefix>:<id>`:
 *
 * - `claim(id)` atomically takes the event (SET NX with a short TTL); false
 *   means another worker holds it or it was already processed.
 * - `markProcessed(id)` records success for the retry window.
 * - `release(id)` drops the claim after a transient failure so the provider's
 *   retry can process it.
 */
export function webhookEventLedger(prefix: string) {
    const key = (id: string) => `${prefix}:${id}`
    return {
        async claim(id: string): Promise<boolean> {
            const claimed = await getRedis().set(key(id), "processing", { nx: true, ex: CLAIM_TTL_SECONDS })
            return claimed !== null
        },
        async markProcessed(id: string): Promise<void> {
            await getRedis().set(key(id), "done", { ex: PROCESSED_TTL_SECONDS })
        },
        async release(id: string): Promise<void> {
            await getRedis().del(key(id))
        },
    }
}
