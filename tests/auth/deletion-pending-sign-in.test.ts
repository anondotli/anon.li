/** An account whose deletion has started can't get a new session, however the sign-in was started. */
import { describe, expect, it, vi } from "vitest"

vi.mock("@/lib/prisma", () => ({
    prisma: { deletionRequest: { findUnique: vi.fn(async () => ({ id: "deletion_1" })) } },
}))

import { auth } from "@/lib/auth/server"

type SessionHook = NonNullable<
    NonNullable<NonNullable<typeof auth.options.databaseHooks>["session"]>["create"]
>["before"]
type HookArguments = Parameters<NonNullable<SessionHook>>

const beforeSession = (path: string) =>
    auth.options.databaseHooks.session.create.before(
        { userId: "user_1" } as HookArguments[0],
        { path, redirect: (url: string) => new Error(`redirect ${url}`) } as unknown as HookArguments[1],
    )

describe("signing in to an account that is being deleted", () => {
    it("sends a magic link back to the login page, which explains it", async () => {
        await expect(beforeSession("/magic-link/verify")).rejects.toThrow(
            /^redirect https?:\/\/[^/]+\/login\?error=ACCOUNT_DELETION_PENDING$/,
        )
    })

    it("refuses every other sign-in with the code", async () => {
        await expect(beforeSession("/callback/:id")).rejects.toMatchObject({
            body: { code: "ACCOUNT_DELETION_PENDING" },
        })
    })
})
