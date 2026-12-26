/**
 * @vitest-environment jsdom
 *
 * A Drop's decryption key must never leave the browser. posthog-js keeps the URL
 * a session or person started on and repeats it in later events and in requests
 * that skip `before_send`, so this runs the real SDK with the app's own options
 * and inspects everything it puts on the wire.
 */
import { gunzipSync, strFromU8 } from "fflate"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const DROP_ID = "abc12345"
const DROP_KEY = "SECRETKEYMATERIAL"
const DROP_URL = `https://anon.li/d/${DROP_ID}#${DROP_KEY}`

const requests: Promise<string>[] = []

async function bodyText(body: unknown): Promise<string> {
    if (body === null || body === undefined) return ""
    if (typeof body === "string") {
        const data = new URLSearchParams(body).get("data")
        return data ? atob(data) : body
    }
    const buffer =
        body instanceof Blob
            ? await new Promise<ArrayBuffer>((resolve, reject) => {
                  const reader = new FileReader()
                  reader.onload = () => resolve(reader.result as ArrayBuffer)
                  reader.onerror = () => reject(reader.error ?? new Error("read failed"))
                  reader.readAsArrayBuffer(body)
              })
            : (body as ArrayBuffer | Uint8Array)
    const bytes = new Uint8Array(buffer)
    return strFromU8(bytes[0] === 0x1f && bytes[1] === 0x8b ? gunzipSync(bytes) : bytes)
}

function record(url: unknown, body: unknown): void {
    requests.push(bodyText(body).then((text) => `${String(url)}\n${text}`))
}

function visit(url: string): void {
    const { jsdom } = globalThis as unknown as { jsdom: { reconfigure(options: { url: string }): void } }
    jsdom.reconfigure({ url })
}

/** Everything sent so far, after giving the SDK time to flush its queues. */
async function sentRequests(): Promise<string[]> {
    await vi.advanceTimersByTimeAsync(10_000)
    return Promise.all(requests)
}

function expectNoSecrets(sent: string[]): void {
    for (const request of sent) {
        expect(request).not.toContain(DROP_KEY)
        expect(request).not.toContain(DROP_ID)
        expect(request).not.toContain("reset-token-value")
    }
}

async function startPostHog() {
    await import("@/instrumentation-client")
    const { default: posthog } = await import("posthog-js")
    return posthog
}

describe("PostHog never receives a Drop key", () => {
    beforeEach(() => {
        vi.useFakeTimers()
        vi.resetModules()
        requests.length = 0
        localStorage.clear()
        sessionStorage.clear()
        vi.stubEnv("NEXT_PUBLIC_POSTHOG_KEY", "phc_test")
        const respond = async (url: unknown, init?: RequestInit) => {
            record(url, init?.body)
            return new Response("{}", { status: 200, headers: { "content-type": "application/json" } })
        }
        vi.stubGlobal("fetch", respond)
        window.fetch = respond as typeof window.fetch
        Object.defineProperty(navigator, "sendBeacon", {
            configurable: true,
            value: (url: string, body: unknown) => {
                record(url, body)
                return true
            },
        })
    })

    afterEach(() => {
        vi.useRealTimers()
        vi.unstubAllGlobals()
        visit("http://localhost:3000/")
    })

    it.each([DROP_URL, "https://anon.li/reset?token=reset-token-value"])(
        "stays off when the visit starts on %s",
        async (url) => {
            visit(url)
            await startPostHog()

            expect(await sentRequests()).toEqual([])
            expect(JSON.stringify({ ...localStorage })).not.toContain(DROP_KEY)
        },
    )

    // One scenario, because the SDK initializes only once per process.
    it("sends nothing about a Drop from stored state or client-side navigation", async () => {
        // What a build without these guards left behind after a Drop visit.
        localStorage.setItem(
            "ph_phc_test_posthog",
            JSON.stringify({ distinct_id: "anon_1", $initial_person_info: { r: "$direct", u: DROP_URL } }),
        )
        visit("https://anon.li/dashboard/form")
        const posthog = await startPostHog()

        history.pushState({}, "", `/d/${DROP_ID}#${DROP_KEY}`)
        posthog.capture("$pageview")
        // A session that expires here restarts with the Drop as its entry page.
        posthog.sessionManager?.resetSessionId()
        posthog.capture("$pageview")
        history.pushState({}, "", "/pricing")
        posthog.capture("$pageview")
        posthog.identify("user_1")

        const sent = await sentRequests()
        const all = sent.join("\n")
        // The scenario is only worth checking if these actually went out.
        for (const expected of ["$pageview", "$identify", "$session_entry_url", "$initial_current_url"]) {
            expect(all).toContain(expected)
        }
        expect(all).not.toContain("/flags/")
        expectNoSecrets(sent)
    })
})
