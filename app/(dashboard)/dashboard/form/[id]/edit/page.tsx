import { redirect, notFound } from "next/navigation"

import { FormBuilderPage } from "@/components/form/dashboard/builder-page"
import { requireWorkspaceSession } from "@/lib/auth/page-guard"
import { scopeFromSession } from "@/lib/auth/session"
import { NotFoundError, ForbiddenError } from "@/lib/errors"
import { FormSchemaDoc } from "@/lib/form/schema"
import { findFormWorkspace } from "@/lib/org/form-workspace"
import { getFormOwnerEntitlements } from "@/lib/services/form/entitlements"
import { FormService } from "@/lib/services/form/service"

import { SwitchWorkspace } from "../switch-workspace"

interface PageProps {
    params: Promise<{ id: string }>
}

export const metadata = {
    title: "Edit form",
}

export default async function EditFormPage({ params }: PageProps) {
    const session = await requireWorkspaceSession()

    const { id } = await params
    const scope = scopeFromSession(session)
    const { limits, tiers, subscribed } = await getFormOwnerEntitlements(scope)
    if (scope.organizationId && !subscribed) redirect("/dashboard/team")

    let form: Awaited<ReturnType<typeof FormService.getFormForOwner>>

    try {
        form = await FormService.getFormForOwner(id, scope)
    } catch (error) {
        if (!(error instanceof NotFoundError || error instanceof ForbiddenError)) throw error
        const workspace = await findFormWorkspace(id, session.user.id)
        if (!workspace) notFound()
        return <SwitchWorkspace {...workspace} />
    }

    const schema = FormSchemaDoc.parse(JSON.parse(form.schemaJson))

    return (
        <FormBuilderPage
            mode="edit"
            limits={limits}
            currentTier={tiers.form}
            initialForm={{
                id: form.id,
                title: form.title,
                description: form.description,
                schema,
                allowFileUploads: form.allowFileUploads,
                maxSubmissions: form.maxSubmissions,
                closesAt: form.closesAt?.toISOString() ?? null,
                hideBranding: form.hideBranding,
                submissionsCount: form.submissionsCount,
                notifyOnSubmission: form.notifyEmailFallback || form.notifyAliasId !== null,
                customKey: form.customKey,
                disabledByUser: form.disabledByUser,
            }}
        />
    )
}
