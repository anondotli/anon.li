import "server-only"

import { getDropLimits, getEffectiveTier, getPlanLimits } from "@/lib/billing/limits"
import { ENTITLING_SUBSCRIPTION_STATUSES } from "@/lib/billing/subscription-entitlement"
import { prisma } from "@/lib/prisma"

/**
 * Assemble a portable personal-workspace data summary for a user, or null when
 * the user no longer exists. Credential secrets, encrypted response payloads,
 * file contents, and team-owned resources are intentionally excluded — org data
 * has its own export (buildOrgDataExport).
 */
export async function buildUserDataExport(userId: string) {
    // Fetch user with all related data
    const user = await prisma.user.findUnique({
        where: { id: userId },
        select: {
            id: true,
            name: true,
            email: true,
            emailVerified: true,
            storageUsed: true,
            storageLimit: true,
            createdAt: true,
            referralPlusUntil: true,
            subscriptions: {
                where: {
                    organizationId: null,
                    status: { in: [...ENTITLING_SUBSCRIPTION_STATUSES] },
                },
                orderBy: { createdAt: "desc" },
                select: {
                    provider: true,
                    product: true,
                    tier: true,
                    status: true,
                    currentPeriodStart: true,
                    currentPeriodEnd: true,
                    cancelAtPeriodEnd: true,
                    createdAt: true,
                },
            },
        },
    })

    if (!user) return null

    // Org-controlled resources have a separate organization export. Keep
    // this download strictly personal even when the user created team rows.
    const personalWhere = { userId, organizationId: null } as const
    const [aliases, domains, drops, forms, recipients, apiKeys] = await Promise.all([
        prisma.alias.findMany({
            where: personalWhere,
            select: {
                email: true,
                localPart: true,
                domain: true,
                active: true,
                format: true,
                recipient: {
                    select: {
                        email: true,
                    },
                },
                aliasRecipients: {
                    orderBy: { ordinal: "asc" },
                    select: { recipient: { select: { email: true } } },
                },
                createdAt: true,
                updatedAt: true,
            },
        }),
        prisma.domain.findMany({
            where: personalWhere,
            select: {
                domain: true,
                verified: true,
                ownershipVerified: true,
                mxVerified: true,
                spfVerified: true,
                dkimVerified: true,
                dkimSelector: true,
                createdAt: true,
                updatedAt: true,
            },
        }),
        prisma.drop.findMany({
            where: personalWhere,
            select: {
                id: true,
                encryptedTitle: true,
                encryptedMessage: true,
                downloads: true,
                maxDownloads: true,
                expiresAt: true,
                customKey: true,
                hideBranding: true,
                deletedAt: true,
                createdAt: true,
                updatedAt: true,
                files: {
                    select: {
                        id: true,
                        encryptedName: true,
                        size: true,
                        mimeType: true,
                    },
                },
            },
        }),
        prisma.form.findMany({
            where: personalWhere,
            select: {
                id: true,
                title: true,
                description: true,
                schemaJson: true,
                active: true,
                disabledByUser: true,
                customKey: true,
                maxSubmissions: true,
                closesAt: true,
                hideBranding: true,
                allowFileUploads: true,
                submissionsCount: true,
                takenDown: true,
                deletedAt: true,
                createdAt: true,
                updatedAt: true,
            },
        }),
        prisma.recipient.findMany({
            where: personalWhere,
            select: {
                email: true,
                verified: true,
                isDefault: true,
                pgpFingerprint: true,
                pgpKeyName: true,
                pgpEncryptSubject: true,
                createdAt: true,
            },
        }),
        prisma.apiKey.findMany({
            where: personalWhere,
            select: {
                keyPrefix: true,
                label: true,
                createdAt: true,
            },
        }),
    ])

    // Get plan info
    const aliasLimits = getPlanLimits(user)
    const dropLimits = getDropLimits(user)
    const tier = getEffectiveTier(user)
    const primarySub = user.subscriptions[0] ?? null

    return {
        exportedAt: new Date().toISOString(),
        profile: {
            id: user.id,
            name: user.name,
            email: user.email,
            emailVerified: user.emailVerified,
            createdAt: user.createdAt,
        },
        subscription: {
            tier,
            provider: primarySub?.provider ?? null,
            product: primarySub?.product ?? null,
            status: primarySub?.status ?? null,
            currentPeriodEnd: primarySub?.currentPeriodEnd ?? null,
            cancelAtPeriodEnd: primarySub?.cancelAtPeriodEnd ?? false,
        },
        subscriptions: user.subscriptions.map((subscription) => ({
            ...subscription,
            currentPeriodStart: subscription.currentPeriodStart?.toISOString() ?? null,
            currentPeriodEnd: subscription.currentPeriodEnd?.toISOString() ?? null,
            createdAt: subscription.createdAt.toISOString(),
        })),
        limits: {
            alias: aliasLimits,
            drop: dropLimits,
        },
        usage: {
            storageUsed: Number(user.storageUsed),
            storageLimit: Number(user.storageLimit),
            aliasCount: aliases.length,
            domainCount: domains.length,
            dropCount: drops.length,
            formCount: forms.length,
        },
        aliases: aliases.map((alias) => {
            const primary = alias.recipient?.email || null
            const recipients = alias.aliasRecipients.map(({ recipient }) => recipient.email)
            return {
                email: alias.email,
                localPart: alias.localPart,
                domain: alias.domain,
                active: alias.active,
                format: alias.format,
                recipient: primary,
                // Every address it forwards to, primary first. Old aliases have
                // only the single recipient.
                recipients: recipients.length > 0 ? recipients : primary ? [primary] : [],
                createdAt: alias.createdAt.toISOString(),
                updatedAt: alias.updatedAt.toISOString(),
            }
        }),
        domains: domains.map((domain) => ({
            ...domain,
            createdAt: domain.createdAt.toISOString(),
            updatedAt: domain.updatedAt.toISOString(),
        })),
        drops: drops.map((drop) => ({
            ...drop,
            totalSize: drop.files.reduce((sum, f) => sum + Number(f.size), 0),
            files: drop.files.map((f) => ({
                ...f,
                size: Number(f.size),
            })),
            expiresAt: drop.expiresAt?.toISOString() || null,
            deletedAt: drop.deletedAt?.toISOString() || null,
            createdAt: drop.createdAt.toISOString(),
            updatedAt: drop.updatedAt.toISOString(),
        })),
        forms: forms.map((form) => ({
            ...form,
            closesAt: form.closesAt?.toISOString() ?? null,
            deletedAt: form.deletedAt?.toISOString() ?? null,
            createdAt: form.createdAt.toISOString(),
            updatedAt: form.updatedAt.toISOString(),
        })),
        recipients: recipients.map((r) => ({
            ...r,
            createdAt: r.createdAt.toISOString(),
        })),
        apiKeys: apiKeys.map((key) => ({
            prefix: key.keyPrefix,
            label: key.label,
            createdAt: key.createdAt.toISOString(),
        })),
    }
}
