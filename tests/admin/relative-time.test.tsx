import { act } from "react"
import { hydrateRoot } from "react-dom/client"
import { renderToString } from "react-dom/server"
import { afterEach, describe, expect, it, vi } from "vitest"

import { RelativeTime } from "@/components/admin/relative-time"

afterEach(() => vi.useRealTimers())

describe("RelativeTime", () => {
    it("hydrates without an error when a minute passes after the server render", async () => {
        const date = new Date("2026-12-26T12:00:00Z")
        vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-26T12:05:59Z") })
        const container = document.createElement("div")
        container.innerHTML = renderToString(<RelativeTime date={date} />)
        expect(container.textContent).toBe("5 minutes ago")
        expect(container.querySelector("time")!.title).toBe("26/12/2026, 12:00 UTC")

        vi.setSystemTime(new Date("2026-12-26T12:06:00Z"))
        const onRecoverableError = vi.fn()
        await act(async () => {
            hydrateRoot(container, <RelativeTime date={date} />, { onRecoverableError })
        })

        expect(onRecoverableError).not.toHaveBeenCalled()
    })
})
