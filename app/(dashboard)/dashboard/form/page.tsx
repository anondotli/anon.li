import { Plus } from "lucide-react"
import Link from "next/link"

import { TeamWorkspaceLocked } from "@/components/dashboard/team/team-workspace-locked"
import { FormListClient } from "@/components/form/dashboard/list-client"
import { Button } from "@/components/ui/button"
import { UsageMeter } from "@/components/ui/usage-meter"
import { requireWorkspaceSession } from "@/lib/auth/page-guard"
import { scopeFromSession } from "@/lib/auth/session"
import { getFormOwnerEntitlements } from "@/lib/services/form/entitlements"
import { FormService } from "@/lib/services/form/service"

export const metadata = {
    title: "Forms",
    description: "Private, end-to-end encrypted forms for confidential intake.",
}

export default async function FormDashboardPage() {
    const session = await requireWorkspaceSession()

    // Purchase-first Teams: an unsubscribed team is a zero-capacity workspace.
    const scope = scopeFromSession(session)
    const entitlements = await getFormOwnerEntitlements(scope)
    if (scope.organizationId && !entitlements.subscribed) {
        return (
            <div className="flex flex-col gap-8">
                <div className="flex flex-col gap-4 border-b border-border/40 pb-6 sm:flex-row sm:items-center sm:justify-between">
                    <div className="space-y-1">
                        <h1 className="font-serif text-3xl font-medium tracking-tight">Forms</h1>
                        <p className="font-light text-muted-foreground">
                            Build end-to-end encrypted forms and manage responses.
                        </p>
                    </div>
                </div>
                <TeamWorkspaceLocked resource="forms" />
            </div>
        )
    }

    const [list, currentMonthSubmissions] = await Promise.all([
        FormService.listForms(scope, { limit: 100 }),
        FormService.countCurrentMonthSubmissions(scope),
    ])

    const { limits, tiers } = entitlements
    const submissionsLimit = limits.submissionsPerMonth
    const upgradeHref = tiers.form === "free" ? "/pricing?form" : undefined

    return (
        <div className="flex flex-col gap-8">
            <div className="flex flex-col gap-4 border-b border-border/40 pb-6 sm:flex-row sm:items-center sm:justify-between">
                <div className="space-y-1">
                    <h1 className="font-serif text-3xl font-medium tracking-tight">Forms</h1>
                    <p className="font-light text-muted-foreground">
                        Build end-to-end encrypted forms and manage responses.
                    </p>
                </div>
                <Button className="flex shrink-0 items-center gap-2" asChild>
                    <Link href="/dashboard/form/new">
                        <Plus className="mr-2 h-4 w-4" />
                        New form
                    </Link>
                </Button>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
                <UsageMeter label="Forms" used={list.total} limit={limits.forms} upgradeHref={upgradeHref} />
                <UsageMeter
                    label="Submissions"
                    used={currentMonthSubmissions}
                    limit={submissionsLimit}
                    caption="Current calendar month"
                    upgradeHref={upgradeHref}
                />
            </div>

            {/* The list keeps its own copy of the forms; switching workspace must start a new one. */}
            <FormListClient key={scope.organizationId ?? "personal"} forms={serialize(list.forms)} />
        </div>
    )
}

function serialize(forms: Awaited<ReturnType<typeof FormService.listForms>>["forms"]) {
    return forms.map((f) => ({
        ...f,
        createdAt: f.createdAt.toISOString(),
        updatedAt: f.updatedAt.toISOString(),
        closesAt: f.closesAt?.toISOString() ?? null,
    }))
}
