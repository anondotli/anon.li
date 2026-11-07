import { beforeEach, describe, expect, it, vi } from "vitest"

const { addRecipients } = vi.hoisted(() => ({ addRecipients: vi.fn() }))

// Exercise the handler directly: policy enforcement is covered by the
// route-policy tests.
vi.mock("@/lib/api/route-policy", () => ({
    withPolicy:
        (_policy: unknown, handler: (ctx: unknown, routeContext: unknown) => Promise<Response>) =>
        (request: Request, routeContext: unknown) =>
            handler({ request, requestId: "req_test", userId: "user-1" }, routeContext),
    scopeFromContext: () => ({ userId: "user-1", organizationId: null, role: null }),
}))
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

    it("leaves notify undefined when the caller omits it", async () => {
        await post({ recipients: [{ email: "r@example.com" }] })

        expect(addRecipients).toHaveBeenCalledWith(expect.anything(), "drop-1", expect.any(Array), {
            restrict: undefined,
            notify: undefined,
        })
    })
})
