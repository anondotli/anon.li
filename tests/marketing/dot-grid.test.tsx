import { fireEvent, render } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { InteractiveDotGrid } from "@/components/marketing/dot-grid"

type Dot = { color: string; x: number; y: number }

let dots: Dot[]
let canvasTop: number

function strongestDot() {
    const opacity = (dot: Dot) => Number(/([\d.]+)\)$/.exec(dot.color)![1])
    return dots.reduce((best, dot) => (opacity(dot) > opacity(best) ? dot : best))
}

describe("InteractiveDotGrid", () => {
    beforeEach(() => {
        dots = []
        canvasTop = 0
        const context = {
            fillStyle: "",
            setTransform: vi.fn(),
            clearRect: vi.fn(),
            putImageData: vi.fn(),
            getImageData: () => ({}),
            fillRect(x: number, y: number) {
                dots.push({ color: this.fillStyle, x: x + 0.5, y: y + 0.5 })
            },
        }
        vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(context as never)
        vi.spyOn(HTMLCanvasElement.prototype, "getBoundingClientRect").mockImplementation(
            () => new DOMRect(0, canvasTop, 400, 600),
        )
        vi.stubGlobal("requestAnimationFrame", (draw: () => void) => {
            queueMicrotask(draw)
            return 1
        })
        // jsdom has no ResizeObserver; restoreMocks resets the shared stub.
        vi.stubGlobal(
            "ResizeObserver",
            class {
                observe() {}
                disconnect() {}
            },
        )
        window.matchMedia = vi.fn().mockReturnValue({ matches: false })
        document.documentElement.style.setProperty("--primary", "0 0% 0%")
    })

    afterEach(() => {
        vi.unstubAllGlobals()
        document.documentElement.removeAttribute("class")
        document.documentElement.removeAttribute("style")
    })

    it("redraws in the new color when the theme changes", async () => {
        render(<InteractiveDotGrid />)
        await vi.waitFor(() => expect(dots[0]?.color).toContain("rgba(0, 0, 0,"))

        dots = []
        document.documentElement.style.setProperty("--primary", "0 0% 100%")
        document.documentElement.classList.add("dark")
        await vi.waitFor(() => expect(dots[0]?.color).toContain("rgba(255, 255, 255,"))
    })

    it("highlights the dots under the cursor after the page was scrolled", async () => {
        render(<InteractiveDotGrid />)
        await vi.waitFor(() => expect(dots.length).toBeGreaterThan(0))

        dots = []
        canvasTop = -200
        fireEvent.mouseMove(document, { clientX: 100, clientY: 100 })
        await vi.waitFor(() => expect(dots.length).toBeGreaterThan(0))
        expect(strongestDot()).toMatchObject({ x: 100, y: 300 })
    })
})
