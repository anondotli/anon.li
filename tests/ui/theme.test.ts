import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"

import { describe, expect, it } from "vitest"

import tailwindConfig from "@/tailwind.config"

type Rgb = [number, number, number]

const ROOT = process.cwd()
const css = readFileSync(join(ROOT, "app/globals.css"), "utf8")

/** The `--name: H S% L%` tokens of one theme block, as sRGB channels. */
function readTokens(selector: string): Record<string, Rgb> {
    const start = css.indexOf(`${selector} {`)
    const block = css.slice(start, css.indexOf("\n  }", start))
    return Object.fromEntries(
        [...block.matchAll(/--([\w-]+): ([\d.]+) ([\d.]+)% ([\d.]+)%;/g)].map(([, name, h, s, l]) => [
            name,
            hslToRgb(Number(h), Number(s) / 100, Number(l) / 100),
        ]),
    )
}

function hslToRgb(h: number, s: number, l: number): Rgb {
    const a = s * Math.min(l, 1 - l)
    const channel = (n: number) => {
        const k = (n + h / 30) % 12
        return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))
    }
    return [channel(0), channel(8), channel(4)]
}

const overlay = (top: Rgb, alpha: number, bottom: Rgb) =>
    top.map((value, i) => value * alpha + bottom[i]! * (1 - alpha)) as Rgb

function luminance(color: Rgb): number {
    const [r, g, b] = color.map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)) as Rgb
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrast(a: Rgb, b: Rgb): number {
    const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number]
    return (light + 0.05) / (dark + 0.05)
}

/** WCAG 2 AA for normal text. */
const AA = 4.5

describe.each([
    ["light", ":root"],
    ["dark", ".dark"],
])("%s theme contrast", (_name, selector) => {
    const tokens = readTokens(selector)
    const token = (name: string) => tokens[name]!

    it.each(["destructive", "success", "warning"])("%s is readable as text and as a fill", (status) => {
        for (const surface of ["background", "card", "secondary"]) {
            expect(contrast(token(status), token(surface)), `on ${surface}`).toBeGreaterThanOrEqual(AA)
            expect(
                contrast(token(status), overlay(token(status), 0.1, token(surface))),
                `on its 10% tint over ${surface}`,
            ).toBeGreaterThanOrEqual(AA)
        }
        const foreground = token(`${status}-foreground`)
        expect(contrast(foreground, token(status)), "label on the fill").toBeGreaterThanOrEqual(AA)
        expect(
            contrast(foreground, overlay(token(status), 0.9, token("background"))),
            "label on the hovered fill",
        ).toBeGreaterThanOrEqual(AA)
    })

    it.each(["background", "card", "secondary", "muted"])("muted text is readable on %s", (surface) => {
        expect(contrast(token("muted-foreground"), token(surface))).toBeGreaterThanOrEqual(AA)
    })
})

describe("Tailwind classes", () => {
    const sources = ["app", "components"].flatMap((dir) =>
        readdirSync(join(ROOT, dir), { recursive: true, encoding: "utf8" })
            .filter((file) => file.endsWith(".tsx"))
            .map((file) => join(dir, file)),
    )

    it("wraps every custom property in var(), without which the class sets an invalid value", () => {
        // `max-h-[--x]` compiles to `max-height: --x`, which left long lists unscrollable.
        const offenders = sources.filter((file) => /[a-z]-\[--/.test(readFileSync(join(ROOT, file), "utf8")))
        expect(offenders).toEqual([])
    })

    it("defines the keyframes of the animations the UI primitives use", () => {
        const { animation, keyframes } = tailwindConfig.theme!.extend as {
            animation: Record<string, string>
            keyframes: Record<string, unknown>
        }
        for (const name of ["caret-blink"]) {
            expect(animation[name]?.split(" ")[0]).toBe(name)
            expect(keyframes).toHaveProperty(name)
        }
    })
})
