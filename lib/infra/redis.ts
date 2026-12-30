import "server-only"

import { Redis } from "@upstash/redis"

import { env } from "@/lib/env"

let client: Redis | null = null

/**
 * The shared Upstash Redis REST client. Created on first use rather than at
 * import, so modules can load before the environment is complete (tests stub it
 * per case; the build evaluates modules without runtime secrets).
 */
export function getRedis(): Redis {
    client ??= new Redis({
        url: env.UPSTASH_REDIS_REST_URL,
        token: env.UPSTASH_REDIS_REST_TOKEN,
        // Per request, retries included, so an unanswered call fails instead of
        // hanging. Only the function form makes an aborted call throw; a plain
        // signal resolves it as an empty result.
        signal: () => AbortSignal.timeout(5_000),
    })
    return client
}
