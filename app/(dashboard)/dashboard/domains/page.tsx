import { AlertTriangle, Globe } from "lucide-react"
import Link from "next/link"
import { redirect } from "next/navigation"

import { TeamWorkspaceLocked } from "@/components/dashboard/team/team-workspace-locked"
import { AddDomainDialog, DomainItem } from "@/components/domain"
import { Progress } from "@/components/ui/progress"
import { requireDashboardSession } from "@/lib/auth/page-guard"
import { scopeFromSession } from "@/lib/auth/session"
import { getPlanLimits } from "@/lib/billing/limits"
import { DOWNGRADE_DELETION_DELAY_DAYS, DOWNGRADE_SCHEDULING_DELAY_DAYS } from "@/lib/constants"
import { getOrgLimitContext, isOrgSubscribed } from "@/lib/data/auth"
import { getDomains } from "@/lib/data/domain"
import { getUserById } from "@/lib/data/user"
export default async function DomainsPage() {
    const session = await requireDashboardSession()

    const user = await getUserById(session.user.id)

    if (!user) redirect("/login")

    // Org-aware: in a team context this lists the org's domains (shared across
    // members), not just the current user's personal domains.
    const scope = scopeFromSession(session)
    if (scope.organizationId && !(await isOrgSubscribed(scope.organizationId))) {
        return (
            <div className="flex flex-col gap-8">
                <div className="border-b border-border/40 pb-6">
                    <h1 className="font-serif text-3xl font-medium tracking-tight">Domains</h1>
                    <p className="font-light text-muted-foreground">Manage your custom domains.</p>
                </div>
                <TeamWorkspaceLocked resource="domains" />
            </div>
        )
    }
    // Map to the fields DomainItem renders: the full row carries the (encrypted)
    // DKIM private key, which must never be serialized to a client component.
    const domains = (await getDomains(scope))
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
        .map((d) => ({
            id: d.id,
            domain: d.domain,
            verified: d.verified,
            ownershipVerified: d.ownershipVerified,
            mxVerified: d.mxVerified,
            spfVerified: d.spfVerified,
            dnsVerified: d.dnsVerified,
            verificationToken: d.verificationToken,
            dkimPublicKey: d.dkimPublicKey,
            dkimSelector: d.dkimSelector,
            dkimVerified: d.dkimVerified,
            scheduledForRemovalAt: d.scheduledForRemovalAt,
            unverifiedAt: d.unverifiedAt,
        }))
    const limitContext = scope.organizationId ? await getOrgLimitContext(scope.organizationId) : user
    const { domains: domainsLimit } = getPlanLimits(limitContext)
    const usagePercent = domainsLimit === -1 ? 0 : Math.min((domains.length / domainsLimit) * 100, 100)
    const isUnlimited = domainsLimit === -1

    return (
        <div className="flex flex-col gap-8">
            <div className="flex items-center justify-between border-b border-border/40 pb-6">
                <div className="space-y-1">
                    <h1 className="font-serif text-3xl font-medium tracking-tight">Domains</h1>
                    <p className="font-light text-muted-foreground">Manage your custom domains.</p>
                </div>
                <AddDomainDialog />
            </div>

            <div className="space-y-3 rounded-xl border p-4">
                <div className="flex items-center justify-between">
                    <span className="text-sm font-medium">Domain Usage</span>
                    <span className="text-sm text-muted-foreground">
                        {domains.length} / {isUnlimited ? "∞" : domainsLimit}
                    </span>
                </div>
                <Progress value={usagePercent} className="h-2" />
            </div>

            {/* Downgrade Warning */}
            {!scope.organizationId && user.downgradedAt && (
                <div className="flex items-start gap-3 rounded-lg border border-destructive/20 bg-destructive/10 px-4 py-3 text-sm text-destructive">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    <div>
                        <p className="font-medium">Your account has been downgraded to the free tier.</p>
                        <p className="mt-1 text-destructive/80">
                            Custom domains are not available on the free tier. Your domains will be scheduled for
                            removal {DOWNGRADE_SCHEDULING_DELAY_DAYS} days after downgrade and permanently deleted{" "}
                            {DOWNGRADE_DELETION_DELAY_DAYS} days later.{" "}
                            <Link href="/dashboard/billing" className="font-medium text-destructive underline">
                                Renew your subscription
                            </Link>{" "}
                            to keep your domains.
                        </p>
                    </div>
                </div>
            )}

            {domains.length === 0 ? (
                <div className="flex flex-col items-center justify-center rounded-3xl border border-dashed border-border/60 bg-secondary/20 p-12 text-center">
                    <div className="mb-4 rounded-full bg-secondary/50 p-4">
                        <Globe className="h-8 w-8 text-muted-foreground" />
                    </div>
                    <h3 className="mb-2 font-serif text-xl font-medium">No custom domains</h3>
                    <p className="mx-auto mb-6 max-w-sm font-light text-muted-foreground">
                        Connect your own domain to create branded aliases like you@yourdomain.com.
                    </p>
                    <AddDomainDialog />
                </div>
            ) : (
                <div className="grid gap-4">
                    {domains.map((domain) => (
                        <DomainItem key={domain.id} domain={domain} />
                    ))}
                </div>
            )}
        </div>
    )
}
