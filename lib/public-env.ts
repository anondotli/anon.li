/**
 * Public (`NEXT_PUBLIC_*`) configuration, usable on the server and in the
 * browser. Each getter reads its variable by its literal name, which Next.js
 * inlines into client bundles at build time; on the server the read stays live.
 * Validated at startup by `validateClientEnv()` (lib/env.ts).
 */
export const publicEnv = {
    get NEXT_PUBLIC_APP_URL(): string {
        return process.env.NEXT_PUBLIC_APP_URL!
    },
    get NEXT_PUBLIC_TURNSTILE_SITE_KEY(): string {
        return process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY!
    },
    get NEXT_PUBLIC_POSTHOG_KEY(): string | undefined {
        return process.env.NEXT_PUBLIC_POSTHOG_KEY || undefined
    },
    get NEXT_PUBLIC_POSTHOG_HOST(): string | undefined {
        return process.env.NEXT_PUBLIC_POSTHOG_HOST || undefined
    },
}
