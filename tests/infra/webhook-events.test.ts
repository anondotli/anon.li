import { describe, expect, it, vi } from "vitest"

const { set, del } = vi.hoisted(() => ({ set: vi.fn(), del: vi.fn() }))

vi.mock("@/lib/infra/redis", () => ({ getRedis: () => ({ set, del }) }))

import { webhookEventLedger } from "@/lib/infra/webhook-events"

describe("webhookEventLedger", () => {
    const events = webhookEventLedger("stripe:event")

    it("claims an event with SET NX and a short TTL", async () => {
        set.mockResolvedValueOnce("OK")

        await expect(events.claim("evt_1")).resolves.toBe(true)
        expect(set).toHaveBeenCalledWith("stripe:event:evt_1", "processing", { nx: true, ex: 300 })
    })

    it("reports an event that is already claimed or processed", async () => {
        set.mockResolvedValueOnce(null)

        await expect(events.claim("evt_1")).resolves.toBe(false)
    })

    it("marks processed events for the retry window and releases failed ones", async () => {
        await events.markProcessed("evt_1")
        await events.release("evt_2")

        expect(set).toHaveBeenCalledWith("stripe:event:evt_1", "done", { ex: 604_800 })
        expect(del).toHaveBeenCalledWith("stripe:event:evt_2")
    })
})
