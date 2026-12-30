import { describe, expect, it, vi } from "vitest"

const { get, set, del } = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn(), del: vi.fn() }))

vi.mock("@/lib/infra/redis", () => ({ getRedis: () => ({ get, set, del }) }))

import { webhookEventLedger } from "@/lib/infra/webhook-events"

describe("webhookEventLedger", () => {
    const events = webhookEventLedger("stripe:event")

    it("claims an event with SET NX and a short TTL", async () => {
        set.mockResolvedValueOnce("OK")

        await expect(events.claim("evt_1")).resolves.toBe("claimed")
        expect(set).toHaveBeenCalledWith("stripe:event:evt_1", "processing", { nx: true, ex: 300 })
    })

    it("tells a processed event apart from one that is still being handled", async () => {
        set.mockResolvedValue(null)

        get.mockResolvedValueOnce("done")
        await expect(events.claim("evt_1")).resolves.toBe("done")
        expect(get).toHaveBeenCalledWith("stripe:event:evt_1")

        get.mockResolvedValueOnce("processing")
        await expect(events.claim("evt_1")).resolves.toBe("in_progress")

        // The claim expired between the two reads: the retry takes it.
        get.mockResolvedValueOnce(null)
        await expect(events.claim("evt_1")).resolves.toBe("in_progress")
    })

    it("marks processed events for the retry window and releases failed ones", async () => {
        await events.markProcessed("evt_1")
        await events.release("evt_2")

        expect(set).toHaveBeenCalledWith("stripe:event:evt_1", "done", { ex: 604_800 })
        expect(del).toHaveBeenCalledWith("stripe:event:evt_2")
    })
})
