import "server-only"

import type { Prisma } from "@prisma/client"

import { prisma } from "@/lib/prisma"

import {
    type SimpleUserRef,
    parsePage,
    sanitizeSearch,
    getPageMetadata,
    prismaPayload,
    ADMIN_PAGE_SIZE,
} from "./shared"

/** Admin read models for drops and forms. */

type AdminDropListRow = {
    id: string
    uploadComplete: boolean
    disabled: boolean
    takenDown: boolean
    takedownReason: string | null
    downloads: number
    maxDownloads: number | null
    customKey: boolean
    expiresAt: Date | null
    viewedAt: Date | null
    createdAt: Date
    user: SimpleUserRef | null
    ownerKey: { id: string; vaultGeneration: number; createdAt: Date } | null
    files: Array<{ size: bigint }>
}

type AdminFormListRow = {
    id: string
    title: string
    active: boolean
    disabledByUser: boolean
    takenDown: boolean
    takedownReason: string | null
    customKey: boolean
    allowFileUploads: boolean
    submissionsCount: number
    maxSubmissions: number | null
    closesAt: Date | null
    deletedAt: Date | null
    createdAt: Date
    // Null for an org-owned form whose creating user was deleted (SetNull).
    user: SimpleUserRef | null
    _count: { submissions: number }
}

type AdminFormDetailRow = {
    id: string
    title: string
    description: string | null
    schemaJson: string
    publicKey: string
    active: boolean
    disabledByUser: boolean
    customKey: boolean
    salt: string | null
    allowFileUploads: boolean
    maxFileSizeOverride: bigint | null
    maxSubmissions: number | null
    closesAt: Date | null
    hideBranding: boolean
    notifyAliasId: string | null
    notifyEmailFallback: boolean
    submissionsCount: number
    takenDown: boolean
    takedownReason: string | null
    takenDownAt: Date | null
    deletedAt: Date | null
    createdAt: Date
    updatedAt: Date
    user: { id: string; email: string; name: string | null; tosViolations: number } | null
    organizationId: string | null
    ownerKey: { id: string; vaultGeneration: number; createdAt: Date; updatedAt: Date } | null
    _count: { submissions: number }
}

type AdminDropDetailRow = {
    id: string
    encryptedTitle: string | null
    encryptedMessage: string | null
    iv: string
    customKey: boolean
    expiresAt: Date | null
    maxDownloads: number | null
    downloads: number
    disabled: boolean
    disabledAt: Date | null
    takenDown: boolean
    takedownReason: string | null
    takenDownAt: Date | null
    uploadComplete: boolean
    viewedAt: Date | null
    deletedAt: Date | null
    createdAt: Date
    updatedAt: Date
    user: { id: string; email: string; name: string | null; tosViolations: number } | null
    ownerKey: { id: string; vaultGeneration: number; createdAt: Date; updatedAt: Date } | null
    files: Array<{
        id: string
        encryptedName: string
        size: bigint
        mimeType: string
        uploadComplete: boolean
        chunkCount: number | null
        chunkSize: number | null
        createdAt: Date
    }>
}

export async function getAdminDrops(params: { search?: string; filter?: string; page?: string }) {
    const search = sanitizeSearch(params.search)
    const filter = params.filter || "all"
    const page = parsePage(params.page)

    const where: Prisma.DropWhereInput = {
        deletedAt: null,
        ...(search && {
            OR: [{ id: { contains: search } }, { user: { email: { contains: search, mode: "insensitive" } } }],
        }),
        ...(filter === "takendown" && { takenDown: true }),
        ...(filter === "disabled" && { disabled: true, takenDown: false }),
        ...(filter === "active" && { disabled: false, takenDown: false }),
        ...(filter === "anonymous" && { userId: null }),
        ...(filter === "incomplete" && { uploadComplete: false }),
    }

    const [drops, total] = await Promise.all([
        prismaPayload<Promise<AdminDropListRow[]>>(
            prisma.drop.findMany({
                where,
                select: {
                    id: true,
                    uploadComplete: true,
                    disabled: true,
                    takenDown: true,
                    takedownReason: true,
                    downloads: true,
                    maxDownloads: true,
                    customKey: true,
                    expiresAt: true,
                    viewedAt: true,
                    createdAt: true,
                    user: {
                        select: { id: true, email: true },
                    },
                    ownerKey: {
                        select: { id: true, vaultGeneration: true, createdAt: true },
                    },
                    files: {
                        select: { size: true },
                    },
                },
                orderBy: { createdAt: "desc" },
                skip: (page - 1) * ADMIN_PAGE_SIZE,
                take: ADMIN_PAGE_SIZE,
            }),
        ),
        prisma.drop.count({ where }),
    ])

    return {
        drops: drops.map((drop) => ({
            ...drop,
            totalSize: drop.files.reduce((sum, file) => sum + Number(file.size), 0),
            fileCount: drop.files.length,
        })),
        total,
        search,
        filter,
        ...getPageMetadata(total, page),
    }
}

export async function getAdminForms(params: { search?: string; filter?: string; page?: string }) {
    const search = sanitizeSearch(params.search)
    const filter = params.filter || "all"
    const page = parsePage(params.page)

    const where: Prisma.FormWhereInput = {
        deletedAt: null,
        ...(search && {
            OR: [
                { id: { contains: search } },
                { title: { contains: search, mode: "insensitive" } },
                { user: { email: { contains: search, mode: "insensitive" } } },
            ],
        }),
        ...(filter === "takendown" && { takenDown: true }),
        // A form is closed by either the owner (`disabledByUser`) or the
        // `active` flag (owner/admin toggle); FormService treats both as closed.
        // AND-wrapped so this OR can't collide with the search OR above.
        ...(filter === "disabled" && {
            takenDown: false,
            AND: [{ OR: [{ disabledByUser: true }, { active: false }] }],
        }),
        ...(filter === "active" && { disabledByUser: false, active: true, takenDown: false }),
        ...(filter === "closed" && { closesAt: { lt: new Date() } }),
    }

    const [forms, total] = await Promise.all([
        prismaPayload<Promise<AdminFormListRow[]>>(
            prisma.form.findMany({
                where,
                select: {
                    id: true,
                    title: true,
                    active: true,
                    disabledByUser: true,
                    takenDown: true,
                    takedownReason: true,
                    customKey: true,
                    allowFileUploads: true,
                    submissionsCount: true,
                    maxSubmissions: true,
                    closesAt: true,
                    deletedAt: true,
                    createdAt: true,
                    user: {
                        select: { id: true, email: true },
                    },
                    _count: {
                        select: { submissions: true },
                    },
                },
                orderBy: { createdAt: "desc" },
                skip: (page - 1) * ADMIN_PAGE_SIZE,
                take: ADMIN_PAGE_SIZE,
            }),
        ),
        prisma.form.count({ where }),
    ])

    return {
        forms,
        total,
        search,
        filter,
        ...getPageMetadata(total, page),
    }
}

export async function getAdminFormDetail(formId: string) {
    const form = prismaPayload<AdminFormDetailRow | null>(
        await prisma.form.findUnique({
            where: { id: formId },
            select: {
                id: true,
                title: true,
                description: true,
                schemaJson: true,
                publicKey: true,
                active: true,
                disabledByUser: true,
                customKey: true,
                salt: true,
                allowFileUploads: true,
                maxFileSizeOverride: true,
                maxSubmissions: true,
                closesAt: true,
                hideBranding: true,
                notifyAliasId: true,
                notifyEmailFallback: true,
                submissionsCount: true,
                takenDown: true,
                takedownReason: true,
                takenDownAt: true,
                deletedAt: true,
                createdAt: true,
                updatedAt: true,
                organizationId: true,
                user: {
                    select: { id: true, email: true, name: true, tosViolations: true },
                },
                ownerKey: {
                    select: { id: true, vaultGeneration: true, createdAt: true, updatedAt: true },
                },
                _count: {
                    select: { submissions: true },
                },
            },
        }),
    )

    if (!form) {
        return null
    }

    return {
        ...form,
        maxFileSizeOverride: form.maxFileSizeOverride?.toString() ?? null,
    }
}

export async function getAdminDropDetail(dropId: string) {
    const drop = prismaPayload<AdminDropDetailRow | null>(
        await prisma.drop.findUnique({
            where: { id: dropId },
            include: {
                user: {
                    select: { id: true, email: true, name: true, tosViolations: true },
                },
                ownerKey: {
                    select: { id: true, vaultGeneration: true, createdAt: true, updatedAt: true },
                },
                files: {
                    select: {
                        id: true,
                        encryptedName: true,
                        size: true,
                        mimeType: true,
                        uploadComplete: true,
                        chunkCount: true,
                        chunkSize: true,
                        createdAt: true,
                    },
                },
            },
        }),
    )

    if (!drop) {
        return null
    }

    return {
        ...drop,
        files: drop.files.map((file) => ({
            ...file,
            size: file.size.toString(),
        })),
    }
}

export async function getAdminFormSubmissions(formId: string) {
    // Metadata only — the payload is E2EE and undecryptable server-side.
    const submissions = await prisma.formSubmission.findMany({
        where: { formId },
        select: {
            id: true,
            createdAt: true,
            readAt: true,
            attachedDropId: true,
            submitter: { select: { id: true, email: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 100,
    })
    return submissions
}
