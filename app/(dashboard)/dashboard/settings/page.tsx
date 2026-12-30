import { Key, ChevronRight, ShieldAlert } from "lucide-react"
import { headers } from "next/headers"
import Link from "next/link"
import { redirect } from "next/navigation"

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Card, CardContent } from "@/components/ui/card"
import { PasswordSettings } from "@/components/vault/password-settings"
import { orgRequiresTwoFactorSetup } from "@/lib/auth/access-policy"
import { requireDashboardSession } from "@/lib/auth/page-guard"
import { auth as betterAuth } from "@/lib/auth/server"
import { getActiveSessions } from "@/lib/data/auth"
import { getConnectedApps } from "@/lib/data/connected-apps"
import { getUserRecord } from "@/lib/data/user"
import { publicEnv } from "@/lib/public-env"
import { getAccountEmailForwarding } from "@/lib/services/account-email"
import { getReferralStats, REFERRAL_REWARD_DAYS } from "@/lib/services/referral"

import { ConnectedApps } from "./connected-apps"
import { DataExportSection } from "./data-export"
import { DeleteAccountSection } from "./delete-account"
import { InviteFriends } from "./invite-friends"
import { SessionManagement } from "./session-management"
import { SettingsForm } from "./settings-form"
import { TwoFactorSettings } from "./two-factor-settings"

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ required?: string }> }) {
    const session = await requireDashboardSession()

    const user = await getUserRecord(session.user.id)

    if (!user) redirect("/login")

    // The admin layout sends admins without 2FA enrolled here (?required=admin-2fa).
    const { required } = await searchParams
    const adminTwoFactorRequired = required === "admin-2fa" && user.isAdmin && !user.twoFactorEnabled

    const [referral, connectedApps, emailForwarding] = await Promise.all([
        getReferralStats(session.user.id),
        getConnectedApps(session.user.id),
        getAccountEmailForwarding(session.user.id, user.email),
    ])
    const referralLink = `${publicEnv.NEXT_PUBLIC_APP_URL}/?ref=${referral.code}`

    // Resolve via better-auth instead of reading the cookie by name — the name
    // carries a `__Secure-` prefix in production.
    const currentSession = await betterAuth.api.getSession({ headers: await headers() })
    const currentSessionId = currentSession?.session?.id ?? null
    const currentSessionCreatedAt = currentSession?.session?.createdAt
        ? new Date(currentSession.session.createdAt).toISOString()
        : null

    const sessionData = (await getActiveSessions(session.user.id)).map((activeSession) => ({
        id: activeSession.id,
        userAgent: activeSession.userAgent,
        createdAt: activeSession.createdAt,
        isCurrent: activeSession.id === currentSessionId,
    }))

    return (
        <div className="space-y-8">
            <div className="border-b border-border/40 pb-6">
                <h1 className="font-serif text-3xl font-medium tracking-tight">Settings</h1>
                <p className="text-sm font-light text-muted-foreground">
                    Manage your account settings and preferences.
                </p>
            </div>
            <div className="grid gap-8">
                {adminTwoFactorRequired && (
                    <Alert>
                        <ShieldAlert className="h-4 w-4" />
                        <AlertTitle>Two-factor authentication required for admin access</AlertTitle>
                        <AlertDescription>
                            Enable two-factor authentication below, then return to the admin panel.
                        </AlertDescription>
                    </Alert>
                )}

                {/* requireWorkspaceSession sends members here from the team's pages. */}
                {orgRequiresTwoFactorSetup(session) && (
                    <Alert>
                        <ShieldAlert className="h-4 w-4" />
                        <AlertTitle>Your team requires two-factor authentication</AlertTitle>
                        <AlertDescription>
                            Enable it under Security below to open this team&apos;s pages, or switch to another
                            workspace at the top of the page.
                        </AlertDescription>
                    </Alert>
                )}

                {/* Profile */}
                <SettingsForm
                    user={{ name: user.name }}
                    email={{
                        email: user.email,
                        emailVerified: user.emailVerified,
                        sessionCreatedAt: currentSessionCreatedAt,
                        accountEmailIsRecipient: emailForwarding.accountEmailIsRecipient,
                    }}
                />

                {/* Invite & earn */}
                <div className="space-y-2">
                    <h4 className="px-1 font-serif text-lg font-medium text-muted-foreground">Invite &amp; earn</h4>
                    <InviteFriends
                        link={referralLink}
                        successfulReferrals={referral.successfulReferrals}
                        plusUntil={referral.plusActive && referral.plusUntil ? referral.plusUntil.toISOString() : null}
                        rewardDays={REFERRAL_REWARD_DAYS}
                    />
                </div>

                {/* Security */}
                <div className="space-y-2">
                    <h4 className="px-1 font-serif text-lg font-medium text-muted-foreground">Security</h4>
                    <div className="grid gap-6">
                        <PasswordSettings />
                        <TwoFactorSettings />
                        <Card className="rounded-3xl border-border/40 shadow-sm">
                            <CardContent className="p-6">
                                <Link
                                    href="/dashboard/api-keys"
                                    className="group flex items-center justify-between rounded-xl bg-secondary/30 p-4 transition-colors hover:bg-secondary/50"
                                >
                                    <div className="flex items-center gap-3">
                                        <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-background">
                                            <Key className="h-5 w-5 text-muted-foreground" />
                                        </div>
                                        <div>
                                            <p className="font-medium">Developer Access</p>
                                            <p className="text-sm text-muted-foreground">
                                                Manage API keys for programmatic access
                                            </p>
                                        </div>
                                    </div>
                                    <ChevronRight className="h-5 w-5 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
                                </Link>
                            </CardContent>
                        </Card>
                        <SessionManagement sessions={sessionData} />
                        <ConnectedApps apps={connectedApps} />
                    </div>
                </div>

                {/* Data Control */}
                <div className="space-y-2">
                    <h4 className="px-1 font-serif text-lg font-medium text-muted-foreground">Data Control</h4>
                    <div className="grid gap-6">
                        <DataExportSection />
                        <DeleteAccountSection />
                    </div>
                </div>
            </div>
        </div>
    )
}
