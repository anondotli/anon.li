import "server-only"

import type { Domain } from "@prisma/client"
import { z } from "zod"

import {
    dkimRecordName,
    dkimTxtValue,
    MX_HOST,
    MX_PRIORITY,
    ownershipTxtValue,
    SPF_RECORD,
} from "@/lib/email/dns-records"

/** The v1 domain contract: the create schema and the domain object. */

export const createDomainSchema = z
    .object({
        domain: z
            .string()
            .trim()
            .toLowerCase()
            .min(1)
            .regex(/^[a-z0-9.-]+\.[a-z]{2,}$/, "Invalid domain format"),
    })
    .strict()

type DomainRow = Pick<
    Domain,
    | "id"
    | "domain"
    | "verified"
    | "ownershipVerified"
    | "mxVerified"
    | "spfVerified"
    | "dkimVerified"
    | "verificationToken"
    | "dkimPublicKey"
    | "dkimSelector"
    | "createdAt"
>

/** A domain with the DNS records it needs, so every response tells the caller what to configure. */
export function serializeDomain(domain: DomainRow) {
    return {
        id: domain.id,
        domain: domain.domain,
        verified: domain.verified,
        ownership_verified: domain.ownershipVerified,
        mx_verified: domain.mxVerified,
        spf_verified: domain.spfVerified,
        dkim_verified: domain.dkimVerified,
        verification_token: domain.verificationToken,
        dkim_public_key: domain.dkimPublicKey,
        dkim_selector: domain.dkimSelector,
        created_at: domain.createdAt.toISOString(),
        dns_records: {
            ownership: { type: "TXT", host: domain.domain, value: ownershipTxtValue(domain.verificationToken) },
            mx: { type: "MX", host: domain.domain, value: MX_HOST, priority: MX_PRIORITY },
            spf: { type: "TXT", host: domain.domain, value: SPF_RECORD },
            dkim:
                domain.dkimPublicKey && domain.dkimSelector
                    ? {
                          type: "TXT",
                          host: `${dkimRecordName(domain.dkimSelector)}.${domain.domain}`,
                          value: dkimTxtValue(domain.dkimPublicKey),
                      }
                    : null,
        },
    }
}
