import { beforeEach, describe, expect, it, vi } from "vitest"

const { addRecipients, rateLimit } = vi.hoisted(() => ({ addRecipients: vi.fn(), rateLimit: vi.fn() }))

// Exercise the handler directly: policy enforcement is covered by the
// route-policy tests.
vi.mock("@/lib/api/route-policy", () => ({
    withPolicy:
        (_policy: unknown, handler: (ctx: unknown, routeContext: unknown) => Promise<Response>) =>
        (request: Request, routeContext: unknown) =>
            handler({ request, requestId: "req_test", userId: "user-1" }, routeContext),
    scopeFromContext: () => ({ userId: "user-1", organizationId: null, role: null }),
}))
vi.mock("@/lib/infra/rate-limit", () => ({ rateLimit }))
vi.mock("@/lib/services/drop/service", () => ({ DropService: { addRecipients, listRecipients: vi.fn() } }))

import { POST } from "@/app/api/v1/drop/[id]/recipients/route"

function post(body: unknown) {
    return POST(
        new Request("https://anon.li/api/v1/drop/drop-1/recipients", { method: "POST", body: JSON.stringify(body) }),
        { params: Promise.resolve({ id: "drop-1" }) },
    )
}

describe("POST /api/v1/drop/[id]/recipients", () => {
    beforeEach(() => {
        addRecipients.mockReset()
        addRecipients.mockResolvedValue([])
        rateLimit.mockReset()
        rateLimit.mockResolvedValue(null)
    })

    it("forwards the notify flag to the service", async () => {
        const response = await post({ recipients: [{ email: "r@example.com" }], restrict: true, notify: true })

        expect(response.status).toBe(200)
        expect(addRecipients).toHaveBeenCalledWith(
            expect.anything(),
            "drop-1",
            [expect.objectContaining({ email: "r@example.com" })],
            { restrict: true, notify: true },
        )
    })

    it("tells which recipients were emailed", async () => {
        const recipient = { id: "rec-1", label: null, token: "raw-token" }
        addRecipients.mockResolvedValue([
            { ...recipient, email: "a@example.com", notified: true },
            { ...recipient, email: "b@example.com", notified: false },
        ])

        const response = await post({
            recipients: [{ email: "a@example.com" }, { email: "b@example.com" }],
            notify: true,
        })

        expect(response.status).toBe(201)
        const { data } = await response.json()
        expect(data).toEqual([
            { id: "rec-1", email: "a@example.com", label: null, access_token: "raw-token", notified: true },
            { id: "rec-1", email: "b@example.com", label: null, access_token: "raw-token", notified: false },
        ])
    })

    it("limits requests that send email, per user, and adds nobody over the limit", async () => {
        rateLimit.mockResolvedValue(new Response(null, { status: 429 }))

        const response = await post({ recipients: [{ email: "r@example.com" }], notify: true })

        expect(response.status).toBe(429)
        expect(rateLimit).toHaveBeenCalledExactlyOnceWith("dropShareEmail", "user-1")
        expect(addRecipients).not.toHaveBeenCalled()
    })

    it("does not charge the email limit when nobody is emailed", async () => {
        await post({ recipients: [{ email: "r@example.com" }] })
        await post({ restrict: true, notify: true })

        expect(rateLimit).not.toHaveBeenCalled()
        expect(addRecipients).toHaveBeenCalledTimes(2)
    })

    it("leaves notify undefined when the caller omits it", async () => {
        await post({ recipients: [{ email: "r@example.com" }] })

        expect(addRecipients).toHaveBeenCalledWith(expect.anything(), "drop-1", expect.any(Array), {
            restrict: undefined,
            notify: undefined,
        })
    })
})
