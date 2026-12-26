import { ArrowLeft } from "lucide-react"
import Link from "next/link"
import { notFound } from "next/navigation"

import { UserLink } from "@/components/admin/entity-link"
import { PageHeader } from "@/components/admin/page-header"
import { DomainVerificationStatus, VerificationBadge } from "@/components/admin/verification-badge"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { requireAdminPage } from "@/lib/auth/page-guard"
import { getAdminDomainDetail } from "@/lib/data/admin/aliases"
import { formatRelativeTime } from "@/lib/format"

import { DomainActions } from "./domain-actions"

export default async function DomainDetailPage({ params }: { params: Promise<{ domainId: string }> }) {
    await requireAdminPage()

    const { domainId } = await params
    const data = await getAdminDomainDetail(domainId)

    if (!data) {
        notFound()
    }

    const { domain, aliases, ownedAliasCount } = data

    return (
        <div className="space-y-8">
            <div className="flex items-center gap-4">
                <Button variant="ghost" size="sm" asChild>
                    <Link href="/admin/domains">
                        <ArrowLeft className="mr-2 h-4 w-4" />
                        Back to Domains
                    </Link>
                </Button>
            </div>

            <PageHeader
                title={domain.domain}
                description="Domain details and verification status"
                actions={
                    <DomainActions
                        domain={{ id: domain.id, domain: domain.domain, verified: domain.verified }}
                        aliasCount={ownedAliasCount}
                    />
                }
            />

            <div className="grid gap-6 md:grid-cols-2">
                <Card>
                    <CardHeader>
                        <CardTitle>Domain Information</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-4">
                        <div className="flex justify-between">
                            <span className="text-muted-foreground">Domain</span>
                            <span className="font-mono">{domain.domain}</span>
                        </div>
                        <div className="flex justify-between">
                            <span className="text-muted-foreground">Status</span>
                            <VerificationBadge verified={domain.verified} />
                        </div>
                        <div className="flex justify-between">
                            <span className="text-muted-foreground">Owner</span>
                            <UserLink user={domain.user} />
                        </div>
                        <div className="flex justify-between">
                            <span className="text-muted-foreground">Created</span>
                            <span>{formatRelativeTime(domain.createdAt)}</span>
                        </div>
                        <div className="flex justify-between">
                            <span className="text-muted-foreground">Catch-all</span>
                            <Badge variant={domain.catchAll ? "default" : "secondary"}>
                                {domain.catchAll ? "Enabled" : "Disabled"}
                            </Badge>
                        </div>
                        {domain.catchAllRecipient && (
                            <div className="flex items-start justify-between gap-4">
                                <span className="text-muted-foreground">Catch-all Recipient</span>
                                <Link
                                    href={`/admin/recipients/${domain.catchAllRecipient.id}`}
                                    className="font-mono text-sm text-primary hover:underline"
                                >
                                    {domain.catchAllRecipient.email}
                                </Link>
                            </div>
                        )}
                        {domain.scheduledForRemovalAt && (
                            <div className="flex justify-between">
                                <span className="text-muted-foreground">Scheduled Removal</span>
                                <span>{formatRelativeTime(domain.scheduledForRemovalAt)}</span>
                            </div>
                        )}
                        <div className="flex justify-between">
                            <span className="text-muted-foreground">Verification Token</span>
                            <code className="rounded bg-muted px-2 py-1 text-xs">{domain.verificationToken}</code>
                        </div>
                    </CardContent>
                </Card>

                <Card>
                    <CardHeader>
                        <CardTitle>Verification Status</CardTitle>
                        <CardDescription>DNS record verification checks</CardDescription>
                    </CardHeader>
                    <CardContent>
                        <DomainVerificationStatus domain={domain} />

                        {domain.dkimSelector && (
                            <div className="mt-4 border-t pt-4">
                                <div className="mb-2 text-sm text-muted-foreground">DKIM Selector</div>
                                <code className="rounded bg-muted px-2 py-1 text-xs">{domain.dkimSelector}</code>
                            </div>
                        )}

                        {domain.dkimPublicKey && (
                            <div className="mt-4">
                                <div className="mb-2 text-sm text-muted-foreground">DKIM Public Key</div>
                                <pre className="max-h-32 overflow-x-auto rounded bg-muted p-2 text-xs">
                                    {domain.dkimPublicKey}
                                </pre>
                            </div>
                        )}
                    </CardContent>
                </Card>
            </div>

            <Card>
                <CardHeader>
                    <CardTitle>Linked Aliases ({aliases.length})</CardTitle>
                    <CardDescription>Aliases using this domain</CardDescription>
                </CardHeader>
                <CardContent>
                    {aliases.length === 0 ? (
                        <p className="text-sm text-muted-foreground">No aliases on this domain yet.</p>
                    ) : (
                        <div className="space-y-2">
                            {aliases.map((alias: (typeof aliases)[number]) => (
                                <div
                                    key={alias.id}
                                    className="flex items-center justify-between border-b py-2 last:border-0"
                                >
                                    <div>
                                        <Link
                                            href={`/admin/aliases/${alias.id}`}
                                            className="font-mono text-sm text-primary hover:underline"
                                        >
                                            {alias.email}
                                        </Link>
                                        <div className="text-xs text-muted-foreground">
                                            Owner: {alias.user?.email || "Unknown"}
                                        </div>
                                    </div>
                                    <Badge variant={alias.active ? "default" : "secondary"}>
                                        {alias.active ? "Active" : "Inactive"}
                                    </Badge>
                                </div>
                            ))}
                        </div>
                    )}
                </CardContent>
            </Card>
        </div>
    )
}
