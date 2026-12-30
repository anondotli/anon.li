import { execFile } from "node:child_process"
import { access, mkdtemp, readdir, readFile, rm, utimes, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { promisify } from "node:util"

import { afterEach, beforeEach, describe, expect, it } from "vitest"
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

async function readCronTimers(): Promise<Array<{ file: string; calendar: string[]; unit: string[] }>> {
    const files = (await readdir(VPS_DIR)).filter((file) => /^anonli-cron-.*\.timer$/.test(file)).sort()
    return Promise.all(
        files.map(async (file) => {
            const source = await readVpsFile(file)
            return { file, calendar: unitValues(source, "OnCalendar"), unit: unitValues(source, "Unit") }
        }),
    )
}

describe("VPS cron timers", () => {
    it("schedules the daily aggregator and the weekly upsell exactly once", async () => {
        const jobs = (await readCronTimers()).map(({ unit }) => unit[0]?.match(/^anonli-cron@([a-z-]+)\.service$/)?.[1])

        // Daily workloads belong in DAILY_JOBS (app/api/cron/daily/route.ts),
        // not in new timers; cleanup already owns incomplete-upload removal.
        expect(jobs.sort()).toEqual(["daily", "heavy-user-upsell"])
        expect(jobs).not.toContain("form-staging")
    })

    it("pins every schedule to one UTC calendar expression", async () => {
        for (const { file, calendar, unit } of await readCronTimers()) {
            expect(calendar, `${file} must have exactly one OnCalendar`).toHaveLength(1)
            expect(calendar[0], `${file} must run in UTC`).toMatch(/ UTC$/)
            expect(unit, `${file} must name exactly one unit`).toHaveLength(1)
        }
    })

    it("points every timer at a cron route handler", async () => {
        for (const { unit } of await readCronTimers()) {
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

describe("VPS backups", () => {
    it("dumps the database every day, into the directory the prune script manages", async () => {
        const timer = await readVpsFile("anonli-backup.timer")
        const service = await readVpsFile("anonli-backup.service")

        expect(unitValues(timer, "OnCalendar")).toEqual(["*-*-* 00:15:00 UTC"])
        expect(unitValues(timer, "Persistent")).toEqual(["true"])
        expect(unitValues(timer, "Unit")).toEqual(["anonli-backup.service"])
        expect(unitValues(service, "User")).toEqual(["deploy"])
        expect(unitValues(service, "ExecStart")).toEqual([
            "/bin/sh /opt/anonli/deploy/vps/backup-db.sh /srv/anonli/backups",
        ])
        expect(unitValues(service, "ReadWritePaths")).toEqual(["/srv/anonli/backups"])
    })

    describe("backup-db.sh", () => {
        const DAY_MS = 86_400_000
        let bin: string
        let backups: string

        beforeEach(async () => {
            bin = await mkdtemp(path.join(tmpdir(), "anonli-bin-"))
            backups = await mkdtemp(path.join(tmpdir(), "anonli-backups-"))
        })
        afterEach(async () => {
            await Promise.all([bin, backups].map((dir) => rm(dir, { recursive: true, force: true })))
        })

        /** Runs the script with a stand-in pg_dump that writes a file and exits with `status`. */
        async function backup(target: string, status = 0): Promise<number> {
            await writeFile(
                path.join(bin, "pg_dump"),
                `#!/bin/sh\nprintf '%s\\n' "$PGPASSWORD" "$@" > "$(dirname "$0")/pg_dump.log"\nfor arg; do case $arg in --file=*) echo dump > "\${arg#--file=}";; esac; done\nexit ${status}\n`,
                { mode: 0o755 },
            )
            try {
                await promisify(execFile)("/bin/sh", [path.join(VPS_DIR, "backup-db.sh"), target], {
                    env: {
                        NODE_ENV: "test",
                        PATH: `${bin}:${process.env.PATH}`,
                        DATABASE_URL: "postgresql://app:p%40ss%2Fword@127.0.0.1:5432/anonli?sslmode=require",
                    },
                })
                return 0
            } catch (error) {
                return (error as { code: number }).code
            }
        }

        async function addOldFile(name: string, days: number) {
            const file = path.join(backups, name)
            await writeFile(file, "dump")
            const time = new Date(Date.now() - days * DAY_MS)
            await utimes(file, time, time)
        }

        it("keeps dumps for less than the 30 days the privacy policy allows", async () => {
            await addOldFile("recent.dump", 28)
            await addOldFile("old.dump", 29.5)
            await addOldFile("killed.dump.partial", 29.5)
            await addOldFile("notes.txt", 100)

            expect(await backup(path.join(backups, "new.dump"))).toBe(0)
            expect((await readdir(backups)).sort()).toEqual(["new.dump", "notes.txt", "recent.dump"])
        })

        it("gives pg_dump the password in the environment, not in its arguments", async () => {
            expect(await backup(path.join(backups, "new.dump"))).toBe(0)

            const [password, ...args] = (await readFile(path.join(bin, "pg_dump.log"), "utf8")).trim().split("\n")
            expect(password).toBe("p@ss/word")
            expect(args.at(-1)).toBe("postgresql://app@127.0.0.1:5432/anonli")
            expect(args.join(" ")).not.toMatch(/p%40ss|p@ss/)
        })

        it("names the daily dump itself when given the directory", async () => {
            expect(await backup(backups)).toBe(0)
            expect(await readdir(backups)).toEqual([expect.stringMatching(/^\d{8}T\d{6}Z-daily\.dump$/)])
        })

        it("leaves no partial dump and deletes nothing when pg_dump fails", async () => {
            await addOldFile("last-good.dump", 40)

            expect(await backup(path.join(backups, "new.dump"), 1)).toBe(1)
            expect(await readdir(backups)).toEqual(["last-good.dump"])
        })
    })
})

describe("VPS alerts", () => {
    it.each(["anonli.service", "anonli-cron@.service", "anonli-backup.service"])(
        "reports a failed %s",
        async (file) => {
            expect(unitValues(await readVpsFile(file), "OnFailure")).toEqual(["anonli-alert@%n.service"])
        },
    )

    it("does not count a clean stop as a failure", async () => {
        // Next.js exits with 143 when systemd stops it.
        expect(unitValues(await readVpsFile("anonli.service"), "SuccessExitStatus")).toEqual(["143"])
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

    it("sends the daily sub-jobs to that same listener", async () => {
        expect(unitValues(await readVpsFile("anonli.service"), "Environment")).toContain(
            "CRON_DISPATCH_ORIGIN=http://127.0.0.1:3000",
        )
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
        const [alertExec] = unitValues(await readVpsFile("anonli-alert@.service"), "ExecStart")
        const deploy = await readVpsFile("deploy.sh")

        expect(cronExec).toMatch(/^\/bin\/sh \/srv\/anonli\/current\/deploy\/vps\/cron\.sh /)
        expect(alertExec).toMatch(/^\/bin\/sh \/opt\/anonli\/deploy\/vps\/alert\.sh /)
        expect(deploy).toContain('exec bash "$SRC/deploy/vps/deploy.sh" --pulled')
        expect(deploy).toContain("run /bin/sh deploy/vps/backup-db.sh ")
    })
})
