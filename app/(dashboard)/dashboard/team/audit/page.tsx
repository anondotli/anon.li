import { ScrollText, ShieldAlert } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Card } from "@/components/ui/card"
import { EmptyState } from "@/components/ui/empty-state"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { meetsMinRole } from "@/lib/auth/ownership"
import { requireWorkspaceSession } from "@/lib/auth/page-guard"
import { getAuditUsers, getOrgAuditLogs, type OrgAuditLogEntry } from "@/lib/data/audit"

export const metadata = {
    title: "Audit log",
    description: "Administrative and security events in your team.",
}

const ACTION_LABELS: Record<string, string> = {
    "org.member.add": "Member added",
    "org.member.remove": "Member removed",
    "org.member.role_change": "Role changed",
    "org.invitation.send": "Invitation sent",
    "org.domain.verify": "Domain verified",
    "org.billing.seats_change": "Seats changed",
    "org.billing.canceled": "Subscription canceled",
    "org.vault.grant": "Team key granted",
    "org.vault.rotate": "Team key rotated",
    "form.retention_cut": "Shorter form retention",
    "form.retention_notice": "Form deletion notice sent",
    "org.security.enforce_2fa_on": "2FA requirement enabled",
    "org.security.enforce_2fa_off": "2FA requirement disabled",
    "org.data.export": "Data exported",
}

/** Friendly fallback for any action we don't have an explicit label for. */
function humanizeAction(action: string): string {
    const last = action.split(".").pop() ?? action
    const words = last.replace(/_/g, " ")
    return words.charAt(0).toUpperCase() + words.slice(1)
}

const dateFmt = new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "UTC",
    timeZoneName: "short",
})

function shorten(id: string): string {
    return id.length > 10 ? `${id.slice(0, 8)}…` : id
}

/** Nobody is the target of an invitation yet, so its row names the invited address instead. */
function invitedEmail(log: OrgAuditLogEntry): string | null {
    if (log.action !== "org.invitation.send" || !log.metadata) return null
    const { email } = JSON.parse(log.metadata) as { email?: unknown }
    return typeof email === "string" ? email : null
}

export default async function TeamAuditPage() {
    const session = await requireWorkspaceSession()

    const orgId = session.activeOrganizationId
    const canView = Boolean(orgId) && meetsMinRole(session.activeOrgRole, "admin")

    if (!orgId || !canView) {
        return (
            <EmptyState
                icon={ShieldAlert}
                title="Audit log unavailable"
                description="Switch to a team you own or administer to view its audit log."
            />
        )
    }

    const logs = await getOrgAuditLogs(orgId, { limit: 200 })

    // Resolve actor/target user ids to display names (audit rows store raw ids).
    const ids = [...new Set(logs.flatMap((l) => [l.actorId, l.targetId]).filter((x): x is string => Boolean(x)))]
    const users = ids.length ? await getAuditUsers(ids) : []
    // Everyone who signed up by email has the same placeholder name, so the address is always shown.
    const nameById = new Map(users.map((u) => [u.id, u.name ? `${u.name} (${u.email})` : u.email]))
    const label = (id: string | null) => (id ? (nameById.get(id) ?? shorten(id)) : "—")
    const targetLabel = (log: OrgAuditLogEntry) => invitedEmail(log) ?? label(log.targetId)

    return (
        <div className="flex flex-col gap-8">
            <div className="space-y-1 border-b border-border/40 pb-6">
                <h1 className="font-serif text-3xl font-medium tracking-tight">Audit log</h1>
                <p className="font-light text-muted-foreground">
                    A record of administrative and security events in your team. Visible to owners and admins.
                </p>
            </div>

            {logs.length === 0 ? (
                <EmptyState
                    icon={ScrollText}
                    title="No events yet"
                    description="Administrative and security actions in your team will appear here."
                />
            ) : (
                <Card>
                    <Table>
                        <TableHeader>
                            <TableRow>
                                <TableHead className="w-[220px]">When</TableHead>
                                <TableHead>Event</TableHead>
                                <TableHead>Actor</TableHead>
                                <TableHead>Target</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {logs.map((l) => (
                                <TableRow key={l.id}>
                                    <TableCell className="whitespace-nowrap text-muted-foreground">
                                        {dateFmt.format(l.createdAt)}
                                    </TableCell>
                                    <TableCell>
                                        <Badge variant="secondary" className="font-normal">
                                            {ACTION_LABELS[l.action] ?? humanizeAction(l.action)}
                                        </Badge>
                                    </TableCell>
                                    <TableCell className="max-w-[200px] truncate" title={label(l.actorId)}>
                                        {label(l.actorId)}
                                    </TableCell>
                                    <TableCell className="max-w-[200px] truncate" title={targetLabel(l)}>
                                        {targetLabel(l)}
                                    </TableCell>
                                </TableRow>
                            ))}
                        </TableBody>
                    </Table>
                </Card>
            )}
        </div>
    )
}
