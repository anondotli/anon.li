import { notFound } from "next/navigation"

import { FormResponsesClient } from "@/components/form/dashboard/responses"
import { requireWorkspaceSession } from "@/lib/auth/page-guard"
import { scopeFromSession } from "@/lib/auth/session"
import { NotFoundError, ForbiddenError } from "@/lib/errors"
import { FormSchemaDoc } from "@/lib/form/schema"
import { findFormWorkspace } from "@/lib/org/form-workspace"
import { FormService } from "@/lib/services/form/service"

import { SwitchWorkspace } from "./switch-workspace"

interface PageProps {
    params: Promise<{ id: string }>
}

export default async function FormDetailPage({ params }: PageProps) {
    const session = await requireWorkspaceSession()

    const { id } = await params
    const scope = scopeFromSession(session)
    let form: Awaited<ReturnType<typeof FormService.getFormForOwner>>
    let submissions: Awaited<ReturnType<typeof FormService.listSubmissions>>
    let stats: Awaited<ReturnType<typeof FormService.getSubmissionStats>>

    try {
        form = await FormService.getFormForOwner(id, scope)
        ;[submissions, stats] = await Promise.all([
            FormService.listSubmissions(id, scope, { limit: 50 }),
            FormService.getSubmissionStats(id, scope),
        ])
    } catch (error) {
        if (!(error instanceof NotFoundError || error instanceof ForbiddenError)) throw error
        const workspace = await findFormWorkspace(id, session.user.id)
        if (!workspace) notFound()
        return <SwitchWorkspace {...workspace} />
    }

    const schema = FormSchemaDoc.parse(JSON.parse(form.schemaJson))

    return (
        <FormResponsesClient
            form={{
                id: form.id,
                title: form.title,
                description: form.description,
                active: form.active,
                disabledByUser: form.disabledByUser,
                takenDown: form.takenDown,
                submissionsCount: form.submissionsCount,
                maxSubmissions: form.maxSubmissions,
                closesAt: form.closesAt?.toISOString() ?? null,
                allowFileUploads: form.allowFileUploads,
                createdAt: form.createdAt.toISOString(),
                hasOwnerKey: form.ownerKey !== null,
                fields: schema.fields.map((field) => ({
                    id: field.id,
                    label: field.label,
                    type: field.type,
                    options: "options" in field ? field.options : undefined,
                    min: field.type === "linear_scale" ? field.min : undefined,
                    max: field.type === "rating" || field.type === "linear_scale" ? field.max : undefined,
                })),
            }}
            submissions={submissions.submissions.map((s) => ({
                id: s.id,
                createdAt: s.createdAt.toISOString(),
                readAt: s.readAt?.toISOString() ?? null,
                hasAttachedDrop: s.hasAttachedDrop,
                attachedDropId: s.attachedDropId,
            }))}
            stats={stats}
        />
    )
}
