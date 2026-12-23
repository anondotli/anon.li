import { access, readdir, readFile } from "node:fs/promises"
import path from "node:path"

import { describe, expect, it } from "vitest"
import { parse } from "yaml"

const VPS_DIR = path.join(process.cwd(), "deploy", "vps")

async function readVpsFile(name: string): Promise<string> {
    return readFile(path.join(VPS_DIR, name), "utf8")
}

/** `Key=value` lines of a systemd unit file (comments and sections skipped). */
function unitValues(source: string, key: string): string[] {
    return source
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => line.startsWith(`${key}=`))
        .map((line) => line.slice(key.length + 1))
}

async function readTimers(): Promise<Array<{ file: string; calendar: string[]; unit: string[] }>> {
    const files = (await readdir(VPS_DIR)).filter((file) => file.endsWith(".timer")).sort()
    return Promise.all(
        files.map(async (file) => {
            const source = await readVpsFile(file)
            return { file, calendar: unitValues(source, "OnCalendar"), unit: unitValues(source, "Unit") }
        }),
    )
}

describe("VPS cron timers", () => {
    it("schedules the daily aggregator and the weekly upsell exactly once", async () => {
        const jobs = (await readTimers()).map(({ unit }) => unit[0]?.match(/^anonli-cron@([a-z-]+)\.service$/)?.[1])

        // Daily workloads belong in DAILY_JOBS (app/api/cron/daily/route.ts),
        // not in new timers; cleanup already owns incomplete-upload removal.
        expect(jobs.sort()).toEqual(["daily", "heavy-user-upsell"])
        expect(jobs).not.toContain("form-staging")
    })

    it("pins every schedule to one UTC calendar expression", async () => {
        for (const { file, calendar, unit } of await readTimers()) {
            expect(calendar, `${file} must have exactly one OnCalendar`).toHaveLength(1)
            expect(calendar[0], `${file} must run in UTC`).toMatch(/ UTC$/)
            expect(unit, `${file} must name exactly one unit`).toHaveLength(1)
        }
    })

    it("points every timer at a cron route handler", async () => {
        for (const { unit } of await readTimers()) {
            const job = unit[0]?.match(/^anonli-cron@([a-z-]+)\.service$/)?.[1]
            expect(job).toBeDefined()
            await expect(
                access(path.join(process.cwd(), "app", "api", "cron", job!, "route.ts")),
            ).resolves.toBeUndefined()
        }
    })

    it("passes CRON_SECRET to curl on stdin, never in argv", async () => {
        const script = await readVpsFile("cron.sh")

        expect(script).toContain("--header @-")
        expect(script).not.toMatch(/curl[^\n]*CRON_SECRET/)
    })
})

describe("VPS ingress", () => {
    it("binds the app to loopback so only cloudflared can reach it", async () => {
        // TRUSTED_PROXY_PROVIDER=cloudflare trusts cf-connecting-ip; a public
        // listener would let any caller forge it.
        const [execStart] = unitValues(await readVpsFile("anonli.service"), "ExecStart")

        // "localhost", not 127.0.0.1: Next.js treats proxy.ts rewrites as
        // external under any other spelling. ipv4first binds it to 127.0.0.1.
        expect(execStart).toMatch(/^node --dns-result-order=ipv4first /)
        expect(execStart).toMatch(/ --hostname localhost /)
        expect(execStart).toMatch(/ --port 3000(?: |$)/)
    })

    it("routes the tunnel to the loopback app and rejects unknown hostnames", async () => {
        const config = parse(await readVpsFile("cloudflared.yml")) as {
            ingress: Array<{ hostname?: string; service: string }>
        }
        const rules = config.ingress

        expect(rules.slice(0, -1).every((rule) => rule.service === "http://127.0.0.1:3000")).toBe(true)
        expect(rules.slice(0, -1).map((rule) => rule.hostname)).toEqual(["anon.li"])
        expect(rules.at(-1)).toEqual({ service: "http_status:404" })
    })
})

describe("VPS sandbox", () => {
    it("runs the app unprivileged with only its cache writable", async () => {
        const unit = await readVpsFile("anonli.service")

        expect(unitValues(unit, "User")).toEqual(["anonli"])
        expect(unitValues(unit, "NoNewPrivileges")).toEqual(["yes"])
        expect(unitValues(unit, "ProtectSystem")).toEqual(["strict"])
        expect(unitValues(unit, "ReadWritePaths")).toEqual(["/srv/anonli/current/.next"])
    })
})

describe("VPS scripts", () => {
    // core.fileMode is off in some checkouts, so the executable bit is not
    // reliably committed: every script must be started through an interpreter.
    it("never depends on a script's executable bit", async () => {
        const [cronExec] = unitValues(await readVpsFile("anonli-cron@.service"), "ExecStart")
        const deploy = await readVpsFile("deploy.sh")

        expect(cronExec).toMatch(/^\/bin\/sh \/srv\/anonli\/current\/deploy\/vps\/cron\.sh /)
        expect(deploy).toContain('exec bash "$SRC/deploy/vps/deploy.sh" --pulled')
        expect(deploy).toContain("run /bin/sh deploy/vps/backup-db.sh ")
    })
})
