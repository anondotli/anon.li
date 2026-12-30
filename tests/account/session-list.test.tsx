import { render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

vi.mock("@/actions/session", () => ({ revokeSessionAction: vi.fn(), revokeAllOtherSessionsAction: vi.fn() }))

import { SessionManagement } from "@/app/(dashboard)/dashboard/settings/session-management"

const WEBKIT = "AppleWebKit/537.36 (KHTML, like Gecko)"
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)"

describe("active sessions", () => {
    it.each([
        ["Chrome on Android", `Mozilla/5.0 (Linux; Android 10; K) ${WEBKIT} Chrome/143.0.0.0 Mobile Safari/537.36`],
        ["Firefox on Android", "Mozilla/5.0 (Android 15; Mobile; rv:145.0) Gecko/145.0 Firefox/145.0"],
        ["Safari on iOS", `${IPHONE} Version/18.1 Mobile/15E148 Safari/604.1`],
        ["Chrome on iOS", `${IPHONE} CriOS/143.0.0.0 Mobile/15E148 Safari/604.1`],
        ["Firefox on iOS", `${IPHONE} FxiOS/145.0 Mobile/15E148 Safari/605.1.15`],
        ["Safari on macOS", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Version/18.1 Safari/605.1.15"],
        ["Edge on Windows", `Mozilla/5.0 (Windows NT 10.0; Win64; x64) ${WEBKIT} Chrome/143.0 Safari/537.36 Edg/143.0`],
        ["Chrome on Linux", `Mozilla/5.0 (X11; Linux x86_64) ${WEBKIT} Chrome/143.0.0.0 Safari/537.36`],
    ])("names %s", (name, userAgent) => {
        render(<SessionManagement sessions={[{ id: "s1", userAgent, createdAt: new Date(), isCurrent: true }]} />)
        expect(screen.getByText(name)).toBeTruthy()
    })
})
