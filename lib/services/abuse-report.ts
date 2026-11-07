import "server-only"

import { randomBytes } from "node:crypto"

import { z } from "zod"

import { DAY_MS } from "@/lib/constants"
import { hashIp } from "@/lib/crypto/ip-hash"
import { encryptReportKey } from "@/lib/crypto/report-encryption"
import { mailboxAddress } from "@/lib/email/from"
import { sendAbuseReportNotificationEmail, sendReportConfirmationEmail } from "@/lib/email/send"
import { ConflictError, NotFoundError, RateLimitError } from "@/lib/errors"
import { checkRateLimit, rateLimiters } from "@/lib/infra/rate-limit"
import { prisma } from "@/lib/prisma"

export const abuseReportSchema = z
    .object({
        serviceType: z.enum(["alias", "drop", "form"]),
        resourceId: z.string().min(2).max(500),
        reason: z.enum(["spam", "illegal", "harassment", "copyright", "malware", "other"]),
        description: z.string().min(20).max(5000),
        contactEmail: z.string().email().max(254).optional().or(z.literal("")),
        decryptionKey: z.string().max(500).optional(),
        turnstileToken: z.string().min(1).max(2048).optional(),
    })
    .strict()

type AbuseReportInput = z.infer<typeof abuseReportSchema>
type ServiceType = AbuseReportInput["serviceType"]

const PRIORITY_BY_REASON: Record<AbuseReportInput["reason"], string> = {
    illegal: "urgent",
    malware: "urgent",
    copyright: "high",
    harassment: "high",
    spam: "normal",
    other: "low",
}

/** Accept share links as well as bare IDs; alias addresses are case-insensitive. */
function normalizeResourceId(serviceType: ServiceType, resourceId: string): string {
    const trimmed = resourceId.trim()
    if (serviceType === "alias") return trimmed.toLowerCase()
    const linkPattern = serviceType === "drop" ? /\/d\/([a-zA-Z0-9_-]+)/ : /\/f\/([a-zA-Z0-9_-]+)/
    return (trimmed.includes("/") && trimmed.match(linkPattern)?.[1]) || trimmed
}

/** The reported resource and whether staff have already taken it down, or null if it doesn't exist. */
async function findReportedResource(serviceType: ServiceType, id: string): Promise<{ takenDown: boolean } | null> {
    switch (serviceType) {
        case "drop": {
            const drop = await prisma.drop.findUnique({ where: { id }, select: { takenDown: true } })
            return drop && { takenDown: drop.takenDown }
        }
        case "alias": {
            const alias = await prisma.alias.findFirst({ where: { email: id }, select: { takenDownAt: true } })
            return alias && { takenDown: alias.takenDownAt !== null }
        }
        case "form": {
            const form = await prisma.form.findUnique({ where: { id }, select: { takenDown: true } })
            return form && { takenDown: form.takenDown }
        }
    }
}

/**
 * File an abuse report from a (Turnstile-verified) visitor.
 *
 * - The reporter's IP is stored only as a peppered hash.
 * - The same IP can report a resource once per 24 hours; a resource accepts at
 *   most a fixed number of reports per day from all reporters.
 * - A drop decryption key, when provided, is stored encrypted.
 * - A report on a resource staff already took down is recorded as resolved.
 *   An owner's own pause doesn't count: the reported party could pause, get
 *   auto-resolved, and unpause.
 */
export async function fileAbuseReport(
    input: AbuseReportInput,
    reporterIp: string,
): Promise<{ trackingToken: string; autoResolved: boolean }> {
    const resourceId = normalizeResourceId(input.serviceType, input.resourceId)
    const resource = await findReportedResource(input.serviceType, resourceId)
    if (!resource) {
        throw new NotFoundError(`The specified ${input.serviceType} could not be found.`)
    }

    const ipHash = hashIp(reporterIp)
    const recentReport = await prisma.abuseReport.findFirst({
        where: {
            reporterIp: ipHash,
            serviceType: input.serviceType,
            resourceId,
            createdAt: { gte: new Date(Date.now() - DAY_MS) },
        },
        select: { id: true },
    })
    if (recentReport) {
        throw new ConflictError("You have already reported this resource recently. Our team will review it.")
    }

    const resourceLimited = await checkRateLimit(
        rateLimiters.reportAbusePerResource,
        `resource:${input.serviceType}:${resourceId}`,
    )
    if (resourceLimited) {
        throw new RateLimitError("This resource has already been reported multiple times. Our team will review it.")
    }

    const decryptionKey = input.serviceType === "drop" && input.decryptionKey ? input.decryptionKey : null
    const trackingToken = randomBytes(16).toString("hex")
    const priority = PRIORITY_BY_REASON[input.reason]
    const autoResolved = resource.takenDown

    await prisma.abuseReport.create({
        data: {
            serviceType: input.serviceType,
            resourceId,
            reason: input.reason,
            description: input.description,
            contactEmail: input.contactEmail || null,
            decryptionKey: decryptionKey ? encryptReportKey(decryptionKey) : null,
            decryptionKeyEncrypted: decryptionKey !== null,
            trackingToken,
            priority,
            reporterIp: ipHash,
            status: autoResolved ? "resolved" : "pending",
            ...(autoResolved && {
                reviewNotes: "Auto-resolved: resource was already taken down at time of report.",
            }),
        },
    })

    // Alert the admin inbox; already-handled reports need no attention.
    if (!autoResolved) {
        await sendAbuseReportNotificationEmail(mailboxAddress("hi"), {
            serviceType: input.serviceType,
            resourceId,
            reason: input.reason,
            priority,
        })
    }
    if (input.contactEmail) {
        await sendReportConfirmationEmail(input.contactEmail, trackingToken)
    }

    return { trackingToken, autoResolved }
}
