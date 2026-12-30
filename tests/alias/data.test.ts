/**
 *
 * Pagination + aggregate-count helpers behind the alias listing (H3): the v1 API
 * and dashboard must not load every alias row for users with unlimited aliases.
 */
import { describe, it, expect, vi, beforeEach } from "vitest"

const { aliasFindMany, aliasFindUnique, aliasFindFirst, aliasGroupBy } = vi.hoisted(() => ({
    aliasFindMany: vi.fn(),
    aliasFindUnique: vi.fn(),
    aliasFindFirst: vi.fn(),
    aliasGroupBy: vi.fn(),
}))

vi.mock("@/lib/prisma", () => ({
    prisma: {
        alias: {
            findMany: aliasFindMany,
            findUnique: aliasFindUnique,
            findFirst: aliasFindFirst,
            groupBy: aliasGroupBy,
        },
    },
}))

import { personalScope } from "@/lib/auth/ownership"
import { countAliasesByFormat, getAliases, getDashboardAliasList, resolveAlias } from "@/lib/data/alias"

const scope = personalScope("user-1")

describe("getAliases pagination", () => {
    beforeEach(() => {
        vi.clearAllMocks()
        aliasFindMany.mockResolvedValue([])
    })

    it("passes take/skip when limit and offset are provided", async () => {
        await getAliases(scope, { limit: 25, offset: 50 })
        expect(aliasFindMany).toHaveBeenCalledWith(expect.objectContaining({ take: 25, skip: 50 }))
    })

    it("breaks createdAt ties by id so offset pages are stable", async () => {
        await getAliases(scope, { limit: 25, offset: 50 })
        expect(aliasFindMany).toHaveBeenCalledWith(
            expect.objectContaining({ orderBy: [{ createdAt: "desc" }, { id: "desc" }] }),
        )
    })

    it("omits take/skip when no pagination options are given", async () => {
        await getAliases(scope)
        const arg = aliasFindMany.mock.calls[0]?.[0] as Record<string, unknown>
        expect(arg).not.toHaveProperty("take")
        expect(arg).not.toHaveProperty("skip")
    })
})

describe("countAliasesByFormat", () => {
    beforeEach(() => vi.clearAllMocks())

    it("maps grouped rows to random/custom/total", async () => {
        aliasGroupBy.mockResolvedValue([
            { format: "RANDOM", _count: { _all: 7 } },
            { format: "CUSTOM", _count: { _all: 3 } },
        ])
        await expect(countAliasesByFormat(scope)).resolves.toEqual({ random: 7, custom: 3, total: 10 })
    })

    it("treats missing formats as zero", async () => {
        aliasGroupBy.mockResolvedValue([{ format: "RANDOM", _count: { _all: 4 } }])
        await expect(countAliasesByFormat(scope)).resolves.toEqual({ random: 4, custom: 0, total: 4 })
    })
})

describe("getDashboardAliasList", () => {
    it("loads key fingerprints, not whole PGP keys, for the recipients", async () => {
        aliasFindMany.mockResolvedValue([])

        await getDashboardAliasList(scope)

        const query = JSON.stringify(aliasFindMany.mock.lastCall![0])
        expect(query.match(/pgpFingerprint/g)).toHaveLength(2)
        expect(query).not.toContain("pgpPublicKey")
    })
})

describe("resolveAlias", () => {
    it("looks addresses up case-insensitively", async () => {
        aliasFindUnique.mockResolvedValue({ id: "alias1", userId: "user-1", organizationId: null })

        const alias = await resolveAlias("Shop@Anon.LI", scope)

        expect(aliasFindUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { email: "shop@anon.li" } }))
        expect(alias).toMatchObject({ id: "alias1" })
    })

    it("does not return an address owned outside the caller's scope", async () => {
        aliasFindUnique.mockResolvedValue({ id: "alias1", userId: "someone-else", organizationId: null })

        await expect(resolveAlias("shop@anon.li", scope)).resolves.toBeNull()
    })
})
