import { AlertTriangle } from "lucide-react"
import Link from "next/link"

import type { DropData, StorageData } from "@/actions/drop"
import { FeaturePromptGrid } from "@/components/dashboard"
import { TeamWorkspaceLocked } from "@/components/dashboard/team/team-workspace-locked"
import { DropDashboardClient, DismissibleUpgradeCard } from "@/components/drop"
import { Button } from "@/components/ui/button"
import { DASHBOARD_FEATURE_PROMPTS } from "@/config/features"
import { meetsMinRole } from "@/lib/auth/ownership"
import { requireWorkspaceSession } from "@/lib/auth/page-guard"
import { scopeFromSession } from "@/lib/auth/session"
import { getEffectiveTier, getDropLimits } from "@/lib/billing/limits"
import { getOrgLimitContext, isOrgSubscribed } from "@/lib/data/auth"
import { getDashboardDrops, getUnfinishedUploads } from "@/lib/data/drop"
import { getUserById } from "@/lib/data/user"

export default async function DropDashboardPage() {
    const session = await requireWorkspaceSession()

    // Scope drops to the active context: personal = the user's own drops; org =
    // the team's shared drops. Purchase-first Teams: an unsubscribed team is a
    // zero-capacity workspace, so gate creation behind a subscribe CTA.
    const scope = scopeFromSession(session)
    if (scope.organizationId && !(await isOrgSubscribed(scope.organizationId))) {
        return (
            <div className="space-y-8">
                <div className="flex items-center justify-between border-b border-border/40 pb-6">
                    <div className="space-y-1">
                        <h1 className="font-serif text-3xl font-medium tracking-tight">Drops</h1>
                        <p className="font-light text-muted-foreground">
                            Create and manage your drops with end-to-end encryption
                        </p>
                    </div>
                </div>
                <TeamWorkspaceLocked resource="drops" />
            </div>
        )
    }

    // Get user with storage info
    const user = await getUserById(session.user.id)

    const orgLimitContext = scope.organizationId ? await getOrgLimitContext(scope.organizationId) : null
    const limitContext = orgLimitContext ?? user
    const tier = getEffectiveTier(limitContext)
    const limits = getDropLimits(limitContext)

    // Fetch drops with files in a single query
    const [drops, unfinishedUploads] = await Promise.all([getDashboardDrops(scope), getUnfinishedUploads(scope)])

    // Transform to serializable format
    const dropsData: DropData[] = drops.map((drop) => ({
        id: drop.id,
        encryptedTitle: drop.encryptedTitle,
        iv: drop.iv,
        downloads: drop.downloads,
        maxDownloads: drop.maxDownloads,
        expiresAt: drop.expiresAt?.toISOString() || null,
        customKey: drop.customKey,
        disabled: drop.disabled,
        takenDown: drop.takenDown,
        takedownReason: drop.takedownReason,
        restrictToRecipients: drop.restrictToRecipients,
        files: drop.files.map((f) => ({
            id: f.id,
            encryptedName: f.encryptedName ?? "",
            size: f.size?.toString() || "0",
            mimeType: f.mimeType ?? "",
            iv: f.iv,
        })),
    }))

    const storageData: StorageData = {
        used: (orgLimitContext?.storageUsed ?? user?.storageUsed ?? BigInt(0)).toString(),
        limit: limits.maxStorage.toString(),
    }

    const storageUsed = Number(orgLimitContext?.storageUsed ?? user?.storageUsed ?? BigInt(0))
    const storagePercent = limits.maxStorage > 0 ? Math.min((storageUsed / limits.maxStorage) * 100, 100) : 0

    return (
        <div className="space-y-8">
            <div className="flex items-center justify-between border-b border-border/40 pb-6">
                <div className="space-y-1">
                    <h1 className="font-serif text-3xl font-medium tracking-tight">Drops</h1>
                    <p className="font-light text-muted-foreground">
                        Create and manage your drops with end-to-end encryption
                    </p>
                </div>
                {tier === "free" && (
                    <Button asChild>
                        <Link href="/pricing?drop">Upgrade</Link>
                    </Button>
                )}
            </div>

            {/* Downgrade Warning */}
            {!scope.organizationId && user?.downgradedAt && (
                <div className="flex items-start gap-3 rounded-lg border border-destructive/20 bg-destructive/10 px-4 py-3 text-sm text-destructive">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    <div>
                        <p className="font-medium">Your account has been downgraded to the free tier.</p>
                        <p className="mt-1">
                            Your existing drops are kept until they expire, but new ones must fit your current limits.{" "}
                            <Link href="/dashboard/billing" className="font-medium text-destructive underline">
                                Renew your subscription
                            </Link>{" "}
                            to get your previous limits back.
                        </p>
                    </div>
                </div>
            )}

            {/* Storage Warning */}
            {limits.maxStorage > 0 && storagePercent >= 80 && (
                <div
                    className={`flex items-center gap-2 rounded-lg px-3 py-2 text-sm ${
                        storagePercent >= 100
                            ? "border border-destructive/20 bg-destructive/10 text-destructive"
                            : "border border-amber-500/20 bg-amber-500/10 text-warning"
                    }`}
                >
                    <span>
                        {storagePercent >= 100
                            ? "You've reached your storage limit. Upgrade for more."
                            : `You're using ${Math.round(storagePercent)}% of your storage.`}
                    </span>
                </div>
            )}

            {/* Feature highlights for free users - now dismissible */}
            {tier === "free" && <DismissibleUpgradeCard />}

            <FeaturePromptGrid
                title="Drop controls worth knowing"
                description="After choosing files, use these controls to decide who can decrypt, how long links stay live, and how recipients receive them."
                featureIds={DASHBOARD_FEATURE_PROMPTS.drop}
                dismissStorageKey="anon-li-drop-controls-dismissed"
            />

            {/* Upload and file list - client component for refresh coordination */}
            <DropDashboardClient
                userTier={tier}
                initialDrops={dropsData}
                initialStorage={storageData}
                unfinishedUploads={unfinishedUploads.map((upload) => ({
                    id: upload.id,
                    startedAt: upload.createdAt.toISOString(),
                    reservedBytes: upload.reservedBytes.toString(),
                }))}
                isTeam={scope.organizationId !== null}
                canDeleteUploads={!scope.organizationId || meetsMinRole(scope.role, "admin")}
            />
        </div>
    )
}
