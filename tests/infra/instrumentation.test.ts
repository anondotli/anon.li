import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("@/lib/env", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/lib/env")>()),
    validateServerEnv: vi.fn(),
    validateClientEnv: vi.fn(),
}))
vi.mock("@/lib/analytics/posthog.server", () => ({ initPostHogServer: vi.fn() }))

import { onRequestError, register } from "@/instrumentation"
import { setErrorSink } from "@/lib/logger"

afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
})

describe("onRequestError", () => {
    const sink = vi.fn()

    beforeEach(() => {
        sink.mockReset()
        setErrorSink(sink)
    })
    afterEach(() => setErrorSink(null))

    it("sends uncaught server errors to error tracking without the request path or headers", async () => {
        const error = Object.assign(new Error("query failed"), { digest: "1234567890" })

        await onRequestError(
            error,
            { path: "/d/abc12345?r=share-token", method: "GET", headers: { cookie: "session=secret" } },
            {
                routerKind: "App Router",
                routePath: "/d/[id]",
                routeType: "render",
                renderSource: "react-server-components",
                revalidateReason: undefined,
            },
        )

        expect(sink).toHaveBeenCalledExactlyOnceWith("Server", "Unhandled request error", error, {
            digest: "1234567890",
            method: "GET",
            routePath: "/d/[id]",
            routeType: "render",
        })
    })
})

describe("register", () => {
    let warn: ReturnType<typeof vi.spyOn>

    beforeEach(() => {
        warn = vi.spyOn(console, "warn").mockImplementation(() => {})
        vi.stubEnv("LOG_LEVEL", "warn")
        vi.stubEnv("NEXT_RUNTIME", "nodejs")
        vi.stubEnv("NODE_ENV", "production")
        for (const name of ["NEXT_PUBLIC_POSTHOG_KEY", "NOWPAYMENTS_API_KEY", "AUTH_GITHUB_ID", "AUTH_GOOGLE_ID"]) {
            vi.stubEnv(name, "configured-value")
        }
    })

    it("names the unset feature settings in production", async () => {
        vi.stubEnv("NEXT_PUBLIC_POSTHOG_KEY", "")
        vi.stubEnv("STRIPE_BUSINESS_YEARLY_PRICE_ID", undefined)

        await register()

        expect(warn).toHaveBeenCalledOnce()
        const entry = String(warn.mock.calls[0]![0])
        expect(entry).toContain("NEXT_PUBLIC_POSTHOG_KEY, STRIPE_BUSINESS_YEARLY_PRICE_ID")
        expect(entry).not.toContain("configured-value")
    })

    it("stays quiet when everything is set, and outside production", async () => {
        await register()
        vi.stubEnv("NODE_ENV", "development")
        vi.stubEnv("NEXT_PUBLIC_POSTHOG_KEY", "")
        await register()

        expect(warn).not.toHaveBeenCalled()
    })
})
