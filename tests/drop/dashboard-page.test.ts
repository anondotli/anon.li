import type { ReactElement, ReactNode } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({ session: vi.fn(), findMany: vi.fn() }))

vi.mock("@/lib/prisma", () => ({ prisma: { drop: { findMany: mocks.findMany } } }))
vi.mock("@/lib/auth/page-guard", () => ({ requireWorkspaceSession: mocks.session }))
vi.mock("@/lib/auth/session", () => ({ scopeFromSession: (session: { scope: unknown }) => session.scope }))
vi.mock("@/lib/data/user", () => ({ getUserById: async () => null }))
vi.mock("@/lib/data/auth", () => ({ isOrgSubscribed: async () => true, getOrgLimitContext: async () => null }))
vi.mock("@/components/dashboard", () => ({ FeaturePromptGrid: () => null }))
vi.mock("@/components/dashboard/team/team-workspace-locked", () => ({ TeamWorkspaceLocked: () => null }))
vi.mock("@/components/drop", () => ({ DropDashboardClient: () => null, DismissibleUpgradeCard: () => null }))

import DropDashboardPage from "@/app/(dashboard)/dashboard/drop/page"
import { DropDashboardClient } from "@/components/drop"
import { orgScope, personalScope, type OwnerScope } from "@/lib/auth/ownership"
import { getUnfinishedUploads, standaloneDropWhere } from "@/lib/data/drop"

const createdAt = new Date("2026-12-26T02:00:00Z")
const finished = {
    id: "finished",
    encryptedTitle: null,
    iv: "iv",
    downloads: 0,
    maxDownloads: null,
    expiresAt: null,
    customKey: false,
    disabled: false,
    takenDown: false,
    takedownReason: null,
    restrictToRecipients: false,
    files: [],
}

async function clientProps(scope: OwnerScope) {
    mocks.session.mockResolvedValue({ user: { id: scope.userId }, scope })
    const page = (await DropDashboardPage()) as ReactElement<{ children: ReactNode[] }>
    const client = page.props.children.find((child) => (child as ReactElement | null)?.type === DropDashboardClient)
    return (client as ReactElement<Parameters<typeof DropDashboardClient>[0]>).props
}

beforeEach(() => {
    mocks.findMany.mockImplementation(async ({ where }: { where: { uploadComplete: boolean } }) =>
        where.uploadComplete
            ? [finished]
            : [{ id: "unfinished", createdAt, files: [{ size: BigInt(300) }, { size: BigInt(20) }] }],
    )
})

describe("Drops page", () => {
    it("passes unfinished uploads separately from the drops", async () => {
        const props = await clientProps(personalScope("user-1"))

        expect(props.initialDrops.map((drop) => drop.id)).toEqual(["finished"])
        expect(props.unfinishedUploads).toEqual([
            { id: "unfinished", startedAt: "2026-12-26T02:00:00.000Z", reservedBytes: "320" },
        ])
    })

    it.each([
        ["personal", personalScope("user-1"), true],
        ["member", orgScope("user-1", "org-1", "member"), false],
        ["admin", orgScope("user-1", "org-1", "admin"), true],
        ["owner", orgScope("user-1", "org-1", "owner"), true],
    ])("applies the drop delete permission in the %s case", async (_name, scope, allowed) => {
        const props = await clientProps(scope)

        expect(props.canDeleteUploads).toBe(allowed)
        expect(props.isTeam).toBe(scope.organizationId !== null)
    })
})

describe("getUnfinishedUploads", () => {
    it("reads only standalone drops of the active workspace", async () => {
        const scope = orgScope("user-1", "org-1", "member")
        await getUnfinishedUploads(scope)

        expect(mocks.findMany).toHaveBeenCalledWith(
            expect.objectContaining({ where: { ...standaloneDropWhere(scope), uploadComplete: false } }),
        )
    })
})
