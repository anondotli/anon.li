/**
 * The proxy's request id is the one route handlers return and log with, so a
 * client error report and the server logs point at the same request.
 */
import { describe, expect, it, vi } from "vitest"

vi.mock("@/lib/auth/session", () => ({ getSession: vi.fn() }))

import { generateRequestId, requestIdFrom } from "@/lib/api/request-id"
import { apiSuccess } from "@/lib/api/response"
import { withPolicy } from "@/lib/api/route-policy"
import { currentRequestId } from "@/lib/infra/request-context"

const forwardedId = "req_0123456789abcdef"

describe("request ids", () => {
    it("reads a well-formed forwarded id and replaces anything else", () => {
        const withHeader = (value: string) => new Request("https://anon.li/api", { headers: { "x-request-id": value } })

        expect(requestIdFrom(withHeader(forwardedId))).toBe(forwardedId)
        expect(requestIdFrom(withHeader("req_0123456789abcdef; injected"))).toMatch(/^req_[0-9a-f]{16}$/)
        expect(requestIdFrom(withHeader("req_0123456789abcdef; injected"))).not.toContain("injected")
        expect(requestIdFrom(new Request("https://anon.li/api"))).not.toBe(
            requestIdFrom(new Request("https://anon.li/api")),
        )
        expect(generateRequestId()).toMatch(/^req_[0-9a-f]{16}$/)
    })

    it("uses the forwarded id in withPolicy responses and in the handler's request context", async () => {
        let contextId: string | undefined
        const GET = withPolicy({ auth: "none" }, async (ctx) => {
            contextId = currentRequestId()
            return apiSuccess({ ok: true }, ctx.requestId)
        })

        const response = await GET(
            new Request("https://anon.li/api/v1/x", { headers: { "x-request-id": forwardedId } }),
        )

        expect(response.headers.get("X-Request-Id")).toBe(forwardedId)
        await expect(response.json()).resolves.toMatchObject({ meta: { request_id: forwardedId } })
        expect(contextId).toBe(forwardedId)
        expect(currentRequestId()).toBeUndefined()
    })
})
