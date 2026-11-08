/**
 * Contract tests for /api/v1/domain*: one domain object (with its DNS
 * records) from every route, 201 on create and { id, deleted } on DELETE.
 */
import { beforeEach, describe, expect, it, vi } from "vitest"

import { POST as REGENERATE_DKIM } from "@/app/api/v1/domain/[id]/dkim/route"
import { DELETE, GET as GET_ONE } from "@/app/api/v1/domain/[id]/route"
import { POST as VERIFY } from "@/app/api/v1/domain/[id]/verify/route"
import { GET, POST } from "@/app/api/v1/domain/route"
import { apiRequest, expectData, expectError, expectList, expectSnakeCase, params } from "@/tests/helpers/api"

const { DomainService, getDomainById, getDomainsNewestFirst } = vi.hoisted(() => ({
    DomainService: {
        createDomain: vi.fn(),
        deleteDomain: vi.fn(),
        verifyDomain: vi.fn(),
        regenerateDkim: vi.fn(),
    },
    getDomainById: vi.fn(),
    getDomainsNewestFirst: vi.fn(),
}))

vi.mock("@/lib/api/route-policy", async () =>
    (await import("@/tests/helpers/route-policy")).fakeRoutePolicy(() => ({
        userId: "user-1",
        organizationId: null,
        orgRole: null,
    })),
)
vi.mock("@/lib/services/domain", () => ({ DomainService }))
vi.mock("@/lib/data/domain", () => ({ getDomainById, getDomainsNewestFirst }))

const domain = {
    id: "dom-1",
    domain: "example.com",
    verified: false,
    ownershipVerified: true,
    mxVerified: false,
    spfVerified: false,
    dkimVerified: false,
    verificationToken: "tok123",
    dkimPublicKey: "-----BEGIN PUBLIC KEY-----\nMIIB\nAQAB\n-----END PUBLIC KEY-----",
    dkimSelector: "default",
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
}

const serialized = {
    id: "dom-1",
    domain: "example.com",
    verified: false,
    ownership_verified: true,
    mx_verified: false,
    spf_verified: false,
    dkim_verified: false,
    verification_token: "tok123",
    dkim_public_key: domain.dkimPublicKey,
    dkim_selector: "default",
    created_at: "2026-01-01T00:00:00.000Z",
    dns_records: {
        ownership: { type: "TXT", host: "example.com", value: "anon.li=tok123" },
        mx: { type: "MX", host: "example.com", value: "mx.anon.li", priority: 10 },
        spf: { type: "TXT", host: "example.com", value: "v=spf1 include:anon.li ~all" },
        dkim: { type: "TXT", host: "default._domainkey.example.com", value: "v=DKIM1; k=rsa; p=MIIBAQAB" },
    },
}

beforeEach(() => {
    getDomainsNewestFirst.mockResolvedValue([domain])
    getDomainById.mockResolvedValue(domain)
    DomainService.createDomain.mockResolvedValue(domain)
    DomainService.verifyDomain.mockResolvedValue({ dnsVerified: false })
})

describe("/api/v1/domain", () => {
    it("lists every domain as one complete page", async () => {
        const { data, meta } = await expectList(await GET(apiRequest("GET", "/api/v1/domain")))
        expect(data).toEqual([serialized])
        expect(meta).toMatchObject({ total: 1, limit: 1, offset: 0, has_more: false })
    })

    it("creates a domain with 201, normalizing the name", async () => {
        const data = await expectData(
            await POST(apiRequest("POST", "/api/v1/domain", { domain: " Example.COM " })),
            201,
        )
        expect(data).toEqual(serialized)
        expectSnakeCase(data)
        expect(DomainService.createDomain).toHaveBeenCalledWith(expect.anything(), "example.com")
    })

    it("rejects an invalid or extra field as a validation failure", async () => {
        await expectError(await POST(apiRequest("POST", "/api/v1/domain", { domain: "nope" })), 400, {
            code: "VALIDATION_ERROR",
            fields: ["domain"],
        })
        await expectError(await POST(apiRequest("POST", "/api/v1/domain", { domain: "a.com", x: 1 })), 400, {
            code: "VALIDATION_ERROR",
        })
    })
})

describe("/api/v1/domain/:id", () => {
    it("returns the domain, or 404", async () => {
        expect(
            await expectData(await GET_ONE(apiRequest("GET", "/api/v1/domain/dom-1"), params({ id: "dom-1" }))),
        ).toEqual(serialized)

        getDomainById.mockResolvedValue(null)
        await expectError(await GET_ONE(apiRequest("GET", "/api/v1/domain/x"), params({ id: "x" })), 404, {
            code: "NOT_FOUND",
        })
    })

    it("answers DELETE with the deleted id", async () => {
        const data = await expectData(
            await DELETE(apiRequest("DELETE", "/api/v1/domain/dom-1"), params({ id: "dom-1" })),
        )
        expect(data).toEqual({ id: "dom-1", deleted: true })
    })

    it("answers verify with the re-read domain and the DNS result", async () => {
        const data = await expectData(
            await VERIFY(apiRequest("POST", "/api/v1/domain/dom-1/verify"), params({ id: "dom-1" })),
        )
        expect(data).toEqual({ ...serialized, dns_verified: false })
    })

    it("answers a DKIM rotation with the updated domain and its new record", async () => {
        const data = await expectData(
            await REGENERATE_DKIM(apiRequest("POST", "/api/v1/domain/dom-1/dkim"), params({ id: "dom-1" })),
        )
        expect(data).toEqual(serialized)
        expect(DomainService.regenerateDkim).toHaveBeenCalledWith(expect.anything(), "dom-1")
    })
})
