import { Key } from "lucide-react"

import { ApiUsageCard } from "@/components/dashboard"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { EmptyState } from "@/components/ui/empty-state"
import { isOrgScope } from "@/lib/auth/ownership"
import { requireWorkspaceSession } from "@/lib/auth/page-guard"
import { scopeFromSession } from "@/lib/auth/session"
import { getApiKeys } from "@/lib/data/api-key"
import { isOrgSubscribed } from "@/lib/data/auth"
import { getOrganizationName } from "@/lib/data/organization"

import { ApiKeyList } from "./api-key-list"
import { CreateApiKeyForm } from "./create-api-key-form"

export default async function ApiKeysPage() {
    const session = await requireWorkspaceSession()

    // List the keys of the ACTIVE scope — the same scope the create/delete
    // actions (runScopedAction) operate in — so a key created while a team is
    // active shows up here, and the page never lists keys the actions can't
    // reach. Personal context: the user's own keys; team context: the team's.
    const scope = scopeFromSession(session)
    const teamScope = isOrgScope(scope)
    const [apiKeys, organizationName, teamSubscribed] = await Promise.all([
        getApiKeys(scope),
        teamScope ? getOrganizationName(scope.organizationId) : null,
        teamScope ? isOrgSubscribed(scope.organizationId) : true,
    ])
    const teamName = organizationName ?? "your team"

    return (
        <div className="space-y-8">
            <div className="border-b border-border/40 pb-6">
                <h1 className="font-serif text-3xl font-medium tracking-tight">API Keys</h1>
                <p className="text-sm font-light text-muted-foreground">
                    Manage your API keys for programmatic access.
                </p>
            </div>

            <div className="grid gap-8">
                {/* Keyed so that switching teams loads the new team's usage. */}
                <ApiUsageCard
                    key={scope.organizationId ?? "personal"}
                    variant="compact"
                    scope={teamScope ? "active" : undefined}
                />

                <Card className="rounded-3xl border-border/40 shadow-sm">
                    <CardHeader className="p-8 pb-4">
                        <CardTitle className="font-serif text-xl font-medium">
                            {teamScope ? `Team API Keys — ${teamName}` : "Your personal API Keys"}
                        </CardTitle>
                        <CardDescription>
                            {teamScope
                                ? `Keys created here belong to ${teamName}: they act on the team's resources and count against the team's API quota. Switch to your personal account to manage your own keys.`
                                : "These keys allow full access to your personal account via the API. Team keys are managed while the team is active. Keep them secure."}
                        </CardDescription>
                    </CardHeader>
                    <CardContent className="grid gap-6 p-8 pt-4">
                        {teamSubscribed ? (
                            // Keyed so that a new key is not shown under another workspace's name.
                            <CreateApiKeyForm key={scope.organizationId ?? "personal"} />
                        ) : (
                            <p className="text-sm text-muted-foreground">
                                Team API keys require an active Business subscription. Subscribe from the Team page, or
                                switch to your personal account to create a personal key.
                            </p>
                        )}

                        <div className="mt-4 space-y-4">
                            {apiKeys.length === 0 ? (
                                <EmptyState
                                    icon={Key}
                                    title="No API keys yet"
                                    description="Create your first API key to access the API programmatically."
                                />
                            ) : (
                                <ApiKeyList apiKeys={apiKeys} />
                            )}
                        </div>
                    </CardContent>
                </Card>
            </div>
        </div>
    )
}
