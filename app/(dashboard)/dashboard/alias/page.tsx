import { Plus, Users, AlertTriangle } from "lucide-react"
import Link from "next/link"
import { redirect } from "next/navigation"

import { CreateAliasDialog, AliasList } from "@/components/alias"
import { FeaturePromptGrid } from "@/components/dashboard"
import { TeamWorkspaceLocked } from "@/components/dashboard/team/team-workspace-locked"
import { InviteBanner } from "@/components/referral/invite-banner"
import { Button } from "@/components/ui/button"
import { Progress } from "@/components/ui/progress"
import { DASHBOARD_FEATURE_PROMPTS } from "@/config/features"
import { meetsMinRole, ownerWhere } from "@/lib/auth/ownership"
import { getSession, scopeFromSession } from "@/lib/auth/session"
import { getDisplayPlanLimits } from "@/lib/billing/limits"
import { DOWNGRADE_DELETION_DELAY_DAYS, DOWNGRADE_SCHEDULING_DELAY_DAYS } from "@/lib/constants"
import { countAliasesByFormat } from "@/lib/data/alias"
import { getOrgLimitContext, isOrgSubscribed } from "@/lib/data/auth"
import { getDomains } from "@/lib/data/domain"
import { getUserById } from "@/lib/data/user"
import { prisma } from "@/lib/prisma"
import { publicEnv } from "@/lib/public-env"
import { RecipientService } from "@/lib/services/recipient"
import { getReferralStats, REFERRAL_REWARD_DAYS } from "@/lib/services/referral"

export default async function DashboardPage() {
    const session = await getSession()
    if (!session?.user?.id) redirect("/login")

    const user = await getUserById(session.user.id)

    if (!user) redirect("/login")

    // Purchase-first Teams: an unsubscribed team is a zero-capacity workspace.
    const scope = scopeFromSession(session)
    if (scope.organizationId && !(await isOrgSubscribed(scope.organizationId))) {
        return (
            <div className="flex flex-col gap-8">
                <div className="flex flex-col gap-4 border-b border-border/40 pb-6 sm:flex-row sm:items-center sm:justify-between">
                    <div className="space-y-1">
                        <h1 className="font-serif text-3xl font-medium tracking-tight">Aliases</h1>
                        <p className="font-light text-muted-foreground">Manage your private email aliases.</p>
                    </div>
                </div>
                <TeamWorkspaceLocked resource="aliases" />
            </div>
        )
    }

    // Ensure user has a default recipient
    await RecipientService.ensureDefaultRecipient(user.id, user.email!)

    // Fetch verified recipients (org recipients when a team is active)
    const recipients = await RecipientService.getVerifiedRecipients(scope)

    // Safety bound: the AliasList client component filters/sorts/decrypts the
    // full set in the browser, so it expects all aliases — but Pro accounts have
    // unlimited random aliases, so we cap the server fetch to avoid an unbounded
    // query/payload. Usage counts come from a DB aggregate below, so the bars
    // stay accurate even when the rendered list is capped. (True scale would
    // call for server-side pagination + search; unreachable at current volume.)
    const ALIAS_RENDER_CAP = 1000
    const [aliases, aliasCounts] = await Promise.all([
        // `include` returns every scalar, so takenDownAt (admin takedown
        // marker) reaches AliasItem, which shows it and locks re-enabling.
        prisma.alias.findMany({
            where: ownerWhere(scope),
            orderBy: { createdAt: "desc" },
            take: ALIAS_RENDER_CAP,
            include: {
                recipient: {
                    select: {
                        id: true,
                        email: true,
                        pgpPublicKey: true,
                    },
                },
                // Full forwarding list so the UI shows/edits every recipient,
                // not just the legacy primary.
                aliasRecipients: {
                    orderBy: { ordinal: "asc" },
                    select: {
                        isPrimary: true,
                        recipient: {
                            select: {
                                id: true,
                                email: true,
                                pgpPublicKey: true,
                            },
                        },
                    },
                },
            },
        }),
        countAliasesByFormat(scope),
    ])
    const customCount = aliasCounts.custom
    const randomCount = aliasCounts.random

    const limitContext = scope.organizationId ? await getOrgLimitContext(scope.organizationId) : user
    const { random: randomLimit, custom: customLimit } = getDisplayPlanLimits(limitContext)

    // Calculate percentages
    const randomPercent = randomLimit === -1 ? 0 : Math.min((randomCount / randomLimit) * 100, 100)
    const customPercent = customLimit === -1 ? 0 : Math.min((customCount / customLimit) * 100, 100)

    // Fetch custom domains for the active scope (org domains when a team is
    // active) so members can create aliases on the team's verified domains.
    let domains: { id: string; domain: string; verified: boolean }[] = []
    try {
        domains = (await getDomains(scope)).map((d) => ({
            id: d.id,
            domain: d.domain,
            verified: d.verified,
        }))
    } catch {
        // Non-critical: domains list enhances the alias form but isn't required.
        // Fall through with empty domains array; user can still create aliases on anon.li.
    }

    // Add the main anon.li domain as a shared domain
    const sharedDomains = [{ id: "anon.li", domain: "anon.li", verified: true }]

    const allDomains = [...sharedDomains, ...domains]

    // Re-routing shared team aliases is admin+ (AliasService.updateAlias);
    // hide those controls from plain members instead of letting them 403.
    const canManageAliases = !scope.organizationId || meetsMinRole(scope.role, "admin")

    // Referral stats double as code provisioning: getReferralStats lazily creates
    // and persists the user's code, so simply landing here mints a shareable link.
    const referral = await getReferralStats(user.id)
    const referralLink = `${publicEnv.NEXT_PUBLIC_APP_URL}/?ref=${referral.code}`

    return (
        <div className="flex flex-col gap-8">
            <div className="flex flex-col gap-4 border-b border-border/40 pb-6 sm:flex-row sm:items-center sm:justify-between">
                <div className="space-y-1">
                    <h1 className="font-serif text-3xl font-medium tracking-tight">Aliases</h1>
                    <p className="font-light text-muted-foreground">Manage your private email aliases.</p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                    <Button variant="outline" asChild>
                        <Link href="/dashboard/alias/recipients">
                            <Users className="mr-2 h-4 w-4" />
                            Recipients
                        </Link>
                    </Button>
                    <CreateAliasDialog domains={allDomains} recipients={recipients} />
                </div>
            </div>

            <InviteBanner
                link={referralLink}
                successfulReferrals={referral.successfulReferrals}
                rewardDays={REFERRAL_REWARD_DAYS}
            />

            <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-3 rounded-xl border p-4">
                    <div className="flex items-center justify-between">
                        <span className="text-sm font-medium">Random Aliases</span>
                        <span className="text-sm text-muted-foreground">
                            {randomCount} / {randomLimit === -1 ? "∞" : randomLimit}
                        </span>
                    </div>
                    <Progress value={randomPercent} className="h-2" />
                </div>
                <div className="space-y-3 rounded-xl border p-4">
                    <div className="flex items-center justify-between">
                        <span className="text-sm font-medium">Custom Aliases</span>
                        <span className="text-sm text-muted-foreground">
                            {customCount} / {customLimit === -1 ? "∞" : customLimit}
                        </span>
                    </div>
                    <Progress value={customPercent} className="h-2" />
                </div>
            </div>

            <FeaturePromptGrid
                title="Alias controls worth knowing"
                description="The basics are one-click aliases, but these controls make aliases easier to route, audit, and organize as your account grows."
                featureIds={DASHBOARD_FEATURE_PROMPTS.alias}
                dismissStorageKey="anon-li-alias-controls-dismissed"
            />

            {/* Downgrade Warning */}
            {!scope.organizationId && user.downgradedAt && (
                <div className="flex items-start gap-3 rounded-lg border border-destructive/20 bg-destructive/10 px-4 py-3 text-sm text-destructive">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    <div>
                        <p className="font-medium">Your account has been downgraded to the free tier.</p>
                        <p className="mt-1 text-destructive/80">
                            Excess resources will be scheduled for removal {DOWNGRADE_SCHEDULING_DELAY_DAYS} days after
                            downgrade and permanently deleted {DOWNGRADE_DELETION_DELAY_DAYS} days later.{" "}
                            <Link href="/dashboard/billing" className="font-medium text-destructive underline">
                                Renew your subscription
                            </Link>{" "}
                            to keep all your resources.
                        </p>
                    </div>
                </div>
            )}

            {/* Usage Warnings */}
            {randomLimit !== -1 && randomCount / randomLimit >= 0.8 && (
                <div
                    className={`flex items-center gap-2 rounded-lg px-3 py-2 text-sm ${
                        randomCount / randomLimit >= 1
                            ? "border border-destructive/20 bg-destructive/10 text-destructive"
                            : "border border-amber-500/20 bg-amber-500/10 text-amber-600 dark:text-amber-400"
                    }`}
                >
                    <span>
                        {randomCount / randomLimit >= 1
                            ? "You've reached your random alias limit. Upgrade for more."
                            : `You're using ${Math.round((randomCount / randomLimit) * 100)}% of your random aliases.`}
                    </span>
                </div>
            )}

            {customLimit !== -1 && customCount / customLimit >= 0.8 && (
                <div
                    className={`flex items-center gap-2 rounded-lg px-3 py-2 text-sm ${
                        customCount / customLimit >= 1
                            ? "border border-destructive/20 bg-destructive/10 text-destructive"
                            : "border border-amber-500/20 bg-amber-500/10 text-amber-600 dark:text-amber-400"
                    }`}
                >
                    <span>
                        {customCount / customLimit >= 1
                            ? "You've reached your custom alias limit. Upgrade for more."
                            : `You're using ${Math.round((customCount / customLimit) * 100)}% of your custom aliases.`}
                    </span>
                </div>
            )}

            {aliases.length === 0 ? (
                <div className="flex flex-col items-center justify-center rounded-3xl border border-dashed border-border/60 bg-secondary/20 p-12 text-center animate-in fade-in-50">
                    <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-primary/10">
                        <Plus className="h-6 w-6 text-primary" />
                    </div>
                    <h3 className="mb-2 font-serif text-xl font-medium">No aliases created</h3>
                    <p className="mx-auto mb-6 max-w-sm font-light text-muted-foreground">
                        You haven&apos;t created any aliases yet. Create one to start protecting your identity.
                    </p>
                    <div className="scale-110">
                        <CreateAliasDialog domains={allDomains} recipients={recipients} />
                    </div>
                </div>
            ) : (
                <AliasList aliases={aliases} recipients={recipients} canManage={canManageAliases} />
            )}
        </div>
    )
}
