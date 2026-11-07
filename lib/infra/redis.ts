import "server-only"

import { Redis } from "@upstash/redis"

let client: Redis | null = null

/**
 * The shared Upstash Redis REST client. Created on first use rather than at
 * import, so modules can load before the environment is complete (tests stub it
 * per case; the build evaluates modules without runtime secrets).
 */
export function getRedis(): Redis {
    client ??= new Redis({
        url: process.env.UPSTASH_REDIS_REST_URL!,
        token: process.env.UPSTASH_REDIS_REST_TOKEN!,
    })
    return client
}
