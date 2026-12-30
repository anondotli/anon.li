/** deploy.sh, stopped before the new release is ready, has to put the working one back. */
import { spawn } from "node:child_process"
import { existsSync } from "node:fs"
import { mkdir, mkdtemp, readdir, readFile, readlink, rm, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

/** Stand-ins for the programs that would touch the host. `$ROOT` is the temporary host. */
const STUBS = {
    // "sudo systemd-run" is a build step and "sudo systemctl" a restart.
    sudo: `case $1 in rm|grep) exec "$@";; journalctl) : > "$ROOT/logs"; PATH=/usr/bin:/bin exec sleep 1;; systemctl) echo "$2 $(basename "$(readlink "$ROOT/srv/current")")" >> "$ROOT/log";; esac`,
    git: `case $1 in rev-parse) echo abc123;; archive) tar -c -C "$ROOT/empty" .;; esac`,
    bun: "",
    sleep: `exec "$(PATH=/usr/bin:/bin command -v sleep)" 0.02`,
    // Only the old release ever answers.
    curl: `case $(readlink "$ROOT/srv/current") in */old) exit 0;; esac; : > "$ROOT/waiting"; exit 7`,
}

describe.skipIf(process.platform !== "linux")("deploy.sh stopped before the new release is ready", () => {
    let root: string

    beforeEach(async () => {
        root = await mkdtemp(path.join(tmpdir(), "anonli-deploy-"))
        for (const dir of ["bin", "empty", "opt", "srv/releases/old", "srv/backups"]) {
            await mkdir(path.join(root, dir), { recursive: true })
        }
        await symlink(path.join(root, "srv/releases/old"), path.join(root, "srv/current"))
        await writeFile(
            path.join(root, "env"),
            "TRUSTED_PROXY_PROVIDER=cloudflare\nNEXT_SERVER_ACTIONS_ENCRYPTION_KEY=abc\n",
        )
        for (const [name, body] of Object.entries(STUBS)) {
            await writeFile(path.join(root, "bin", name), `#!/bin/sh\n${body}\n`, { mode: 0o755 })
        }
        const script = await readFile(path.join(process.cwd(), "deploy/vps/deploy.sh"), "utf8")
        await writeFile(
            path.join(root, "deploy.sh"),
            script
                .replaceAll("/etc/anonli/anonli.env", path.join(root, "env"))
                .replaceAll("/opt/anonli", path.join(root, "opt"))
                .replaceAll("/srv/anonli", path.join(root, "srv"))
                .replace("PATH=/usr/local/bin:/usr/bin command -v node", "command -v node"),
        )
    })
    afterEach(() => rm(root, { recursive: true, force: true }))

    it.each([
        ["SIGHUP", "waiting"],
        ["SIGINT", "waiting"],
        ["SIGTERM", "waiting"],
        // The release failed, and the script is showing its log before it rolls back.
        ["SIGHUP", "logs"],
        ["SIGTERM", "logs"],
        ["closed output", "waiting"],
        ["closed output", "logs"],
    ] as const)("restores the previous release on %s (%s)", async (stop, stage) => {
        const child = spawn("bash", [path.join(root, "deploy.sh"), "--pulled"], {
            env: { NODE_ENV: "test", ROOT: root, PATH: `${root}/bin:${process.env.PATH}` },
            stdio: ["ignore", "pipe", "pipe"],
        })
        child.stdout.resume()
        child.stderr.resume()
        const exited = new Promise((resolve) => child.once("exit", resolve))
        await vi.waitFor(() => expect(existsSync(path.join(root, stage))).toBe(true), { timeout: 10_000 })
        expect(await readlink(path.join(root, "srv/current"))).not.toMatch(/\/old$/)

        if (stop === "closed output") {
            child.stdout.destroy()
            child.stderr.destroy()
        } else {
            child.kill(stop)
        }
        await exited

        expect(await readlink(path.join(root, "srv/current"))).toMatch(/\/old$/)
        expect(await readdir(path.join(root, "srv/releases"))).toEqual(["old"])
        expect((await readFile(path.join(root, "log"), "utf8")).trim().split("\n").at(-1)).toBe("restart old")
    })
})
