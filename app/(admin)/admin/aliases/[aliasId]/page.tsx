import { ArrowLeft, Mail, MailX, Clock, Tag, FileText, Globe, Inbox, Users } from "lucide-react"
import Link from "next/link"
import { notFound } from "next/navigation"

import { UserLink } from "@/components/admin/entity-link"
import { PageHeader } from "@/components/admin/page-header"
import { VerificationBadge } from "@/components/admin/verification-badge"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { requireAdminPage } from "@/lib/auth/page-guard"
import { getAdminAliasDetail } from "@/lib/data/admin/aliases"
import { SHARED_ALIAS_DOMAINS } from "@/lib/data/domain"
import { formatRelativeTime, formatDateTime } from "@/lib/format"

import { AliasActions } from "./alias-actions"

export default async function AliasDetailPage({ params }: { params: Promise<{ aliasId: string }> }) {
    await requireAdminPage()

    const { aliasId } = await params
    const data = await getAdminAliasDetail(aliasId)

    if (!data) {
        notFound()
    }

    const { alias, domain } = data

    return (
        <div className="space-y-8">
            <div className="flex items-center gap-4">
                <Button variant="ghost" size="sm" asChild>
                    <Link href="/admin/aliases">
                        <ArrowLeft className="mr-2 h-4 w-4" />
                        Back to Aliases
                    </Link>
                </Button>
            </div>

            <PageHeader
                title={alias.email}
                description="Alias details and statistics"
                actions={
                    <AliasActions
                        alias={{
                            id: alias.id,
                            email: alias.email,
                            active: alias.active,
                            takenDown: alias.takenDownAt !== null,
                            sharedDomain: SHARED_ALIAS_DOMAINS.has(alias.domain),
                        }}
                    />
                }
            />

            <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-4">
                <Card>
                    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                        <CardTitle className="text-sm font-medium">Emails Received</CardTitle>
                        <Mail className="h-4 w-4 text-muted-foreground" />
                    </CardHeader>
                    <CardContent>
                        <div className="text-2xl font-bold">{alias.emailsReceived}</div>
                        <p className="text-xs text-muted-foreground">Total forwarded</p>
                    </CardContent>
                </Card>

                <Card>
                    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                        <CardTitle className="text-sm font-medium">Emails Blocked</CardTitle>
                        <MailX className="h-4 w-4 text-muted-foreground" />
                    </CardHeader>
                    <CardContent>
                        <div className="text-2xl font-bold">{alias.emailsBlocked}</div>
                        <p className="text-xs text-muted-foreground">Spam/blocked</p>
                    </CardContent>
                </Card>

                <Card>
                    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                        <CardTitle className="text-sm font-medium">Last Email</CardTitle>
                        <Clock className="h-4 w-4 text-muted-foreground" />
                    </CardHeader>
                    <CardContent>
                        <div className="text-2xl font-bold">
                            {alias.lastEmailAt ? formatRelativeTime(alias.lastEmailAt) : "Never"}
                        </div>
                        <p className="text-xs text-muted-foreground">
                            {alias.lastEmailAt ? formatDateTime(alias.lastEmailAt) : "No emails yet"}
                        </p>
                    </CardContent>
                </Card>

                <Card>
                    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                        <CardTitle className="text-sm font-medium">Status</CardTitle>
                    </CardHeader>
                    <CardContent>
                        <Badge variant={alias.active ? "default" : "secondary"} className="px-3 py-1 text-lg">
                            {alias.active ? "Active" : "Inactive"}
                        </Badge>
                    </CardContent>
                </Card>
            </div>

            <div className="grid gap-6 md:grid-cols-2">
                <Card>
                    <CardHeader>
                        <CardTitle>Alias Information</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-4">
                        <div className="flex items-start justify-between">
                            <span className="flex items-center gap-2 text-muted-foreground">
                                <Mail className="h-4 w-4" /> Email
                            </span>
                            <span className="text-right font-mono">{alias.email}</span>
                        </div>
                        <div className="flex justify-between">
                            <span className="text-muted-foreground">Format</span>
                            <Badge variant="outline">{alias.format}</Badge>
                        </div>
                        {alias.encryptedLabel && (
                            <div className="flex items-start justify-between">
                                <span className="flex items-center gap-2 text-muted-foreground">
                                    <Tag className="h-4 w-4" /> Label
                                </span>
                                <Badge variant="outline">Encrypted</Badge>
                            </div>
                        )}
                        {alias.encryptedNote && (
                            <div className="flex items-start justify-between">
                                <span className="flex items-center gap-2 text-muted-foreground">
                                    <FileText className="h-4 w-4" /> Note
                                </span>
                                <Badge variant="outline">Encrypted</Badge>
                            </div>
                        )}
                        {(alias.legacyLabel || alias.legacyNote) && (
                            <div className="flex items-start justify-between">
                                <span className="flex items-center gap-2 text-muted-foreground">
                                    <FileText className="h-4 w-4" /> Legacy metadata
                                </span>
                                <Badge variant="secondary">Pending user vault migration</Badge>
                            </div>
                        )}
                        <div className="flex justify-between">
                            <span className="text-muted-foreground">Created</span>
                            <span>{formatRelativeTime(alias.createdAt)}</span>
                        </div>
                    </CardContent>
                </Card>

                <Card>
                    <CardHeader>
                        <CardTitle>Related Resources</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-4">
                        <div className="rounded-lg bg-muted/50 p-3">
                            <div className="mb-1 flex items-center gap-2 text-sm text-muted-foreground">
                                <Users className="h-4 w-4" /> Owner
                            </div>
                            <UserLink user={alias.user} />
                        </div>

                        <div className="rounded-lg bg-muted/50 p-3">
                            <div className="mb-1 flex items-center gap-2 text-sm text-muted-foreground">
                                <Inbox className="h-4 w-4" /> Recipients
                            </div>
                            {alias.recipients.length > 0 ? (
                                <div className="space-y-2">
                                    {alias.recipients.map((recipient) => (
                                        <div key={recipient.id} className="flex items-center justify-between gap-3">
                                            <div className="min-w-0">
                                                <Link
                                                    href={`/admin/recipients/${recipient.id}`}
                                                    className="font-mono text-sm text-primary hover:underline"
                                                >
                                                    {recipient.email}
                                                </Link>
                                                <div className="text-xs text-muted-foreground">
                                                    {recipient.isPrimary ? "Primary" : `Route ${recipient.ordinal + 1}`}{" "}
                                                    · {recipient.source}
                                                </div>
                                            </div>
                                            <VerificationBadge verified={recipient.verified} size="sm" />
                                        </div>
                                    ))}
                                </div>
                            ) : (
                                <span className="text-muted-foreground">No recipient</span>
                            )}
                        </div>

                        <div className="rounded-lg bg-muted/50 p-3">
                            <div className="mb-1 flex items-center gap-2 text-sm text-muted-foreground">
                                <Globe className="h-4 w-4" /> Domain
                            </div>
                            {domain ? (
                                <div className="flex items-center justify-between">
                                    <Link
                                        href={`/admin/domains/${domain.id}`}
                                        className="font-mono text-sm text-primary hover:underline"
                                    >
                                        {domain.domain}
                                    </Link>
                                    <VerificationBadge verified={domain.verified} size="sm" />
                                </div>
                            ) : (
                                <span className="font-mono text-sm">{alias.domain} (system)</span>
                            )}
                        </div>
                    </CardContent>
                </Card>
            </div>
        </div>
    )
}
