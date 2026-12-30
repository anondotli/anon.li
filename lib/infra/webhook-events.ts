import "server-only"

import { getRedis } from "@/lib/infra/redis"

/** A claim expires so a crashed handler's event is retried by the provider. */
const CLAIM_TTL_SECONDS = 5 * 60
/** Processed markers outlive every provider's retry window. */
const PROCESSED_TTL_SECONDS = 7 * 24 * 60 * 60

/** How long a provider should wait before resending an event that is still being handled. */
export const IN_PROGRESS_RETRY_AFTER_SECONDS = 60

/**
 * At-most-once processing for provider webhooks, keyed in Redis under
 * `<prefix>:<id>`:
 *
 * - `claim(id)` atomically takes the event (SET NX with a short TTL). "done"
 *   means it was already processed and can be acknowledged. "in_progress"
 *   means another delivery holds it: do not acknowledge, because the provider
 *   would stop retrying and the event is lost if that handler crashed.
 * - `markProcessed(id)` records success for the retry window.
 * - `release(id)` drops the claim after a transient failure so the provider's
 *   retry can process it.
 */
export function webhookEventLedger(prefix: string) {
    const key = (id: string) => `${prefix}:${id}`
    return {
        async claim(id: string): Promise<"claimed" | "in_progress" | "done"> {
            const claimed = await getRedis().set(key(id), "processing", { nx: true, ex: CLAIM_TTL_SECONDS })
            if (claimed !== null) return "claimed"
            return (await getRedis().get(key(id))) === "done" ? "done" : "in_progress"
        },
        async markProcessed(id: string): Promise<void> {
            await getRedis().set(key(id), "done", { ex: PROCESSED_TTL_SECONDS })
        },
        async release(id: string): Promise<void> {
            await getRedis().del(key(id))
        },
    }
}
