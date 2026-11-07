import { AlertTriangle } from "lucide-react"
import { headers } from "next/headers"
import { redirect } from "next/navigation"

import { DashboardNav, UserNav, DashboardBranding, DashboardMobileNav } from "@/components/dashboard"
import { OrgSwitcher } from "@/components/dashboard/org-switcher"
import { FileDropProvider } from "@/components/drop/provider"
import { PromoBar } from "@/components/promotions/promo-bar"
import { ReferralClaim } from "@/components/referral/referral-claim"
import { PostHogIdentify } from "@/components/shared/posthog-identify"
import { VaultGate } from "@/components/vault/vault-gate"
import { VaultProvider } from "@/components/vault/vault-provider"
import { sanitizeAuthCallbackUrl } from "@/lib/auth/safe-callback-url"
import { getSession } from "@/lib/auth/session"
import { getPromotionForUser } from "@/lib/billing/promotions"
import { prisma } from "@/lib/prisma"

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
    const session = await getSession()

    if (!session?.user || (session.user.twoFactorEnabled && !session.twoFactorVerified)) {
        const callbackUrl = encodeURIComponent(sanitizeAuthCallbackUrl((await headers()).get("x-pathname")))
        redirect(session?.user ? `/2fa?callbackUrl=${callbackUrl}` : `/login?callbackUrl=${callbackUrl}`)
    }

    const user = await prisma.user.findUnique({
        where: { id: session.user.id },
        select: {
            banned: true,
            banReason: true,
            banAliasCreation: true,
            banFileUpload: true,
        },
    })

    // Revoke sessions and redirect if user doesn't exist
    if (!user) {
        await prisma.session.deleteMany({ where: { userId: session.user.id } })
        redirect("/login")
    }

    const security = await prisma.userSecurity.findUnique({
        where: { userId: session.user.id },
        select: { id: true },
    })

    if (!security) {
        redirect("/setup")
    }

    // Never shown to paying customers (checked server-side) or suspended accounts.
    const promotion = user.banned ? null : await getPromotionForUser(session.user.id)

    return (
        <FileDropProvider>
            <VaultProvider>
                <ReferralClaim />
                <PostHogIdentify />
                <div className="flex min-h-screen flex-col bg-background">
                    <header className="sticky top-0 z-50 w-full border-b border-border/40 bg-background/80 backdrop-blur-md">
                        <div className="container flex h-16 items-center">
                            <DashboardMobileNav />
                            <DashboardBranding />
                            <div className="flex flex-1 items-center justify-end space-x-2">
                                <OrgSwitcher />
                                <UserNav user={session.user} />
                            </div>
                        </div>
                    </header>

                    {promotion && <PromoBar promotion={promotion} />}

                    {(user?.banned || user?.banAliasCreation || user?.banFileUpload) && (
                        <div className="flex items-center justify-center gap-2 border-b border-destructive/20 bg-destructive/15 px-4 py-3 text-center text-sm font-medium text-destructive">
                            <AlertTriangle className="h-4 w-4" />
                            <span>
                                {user.banned
                                    ? `ACCOUNT SUSPENDED: ${user.banReason || "Your account has been restricted due to a violation of our terms."}`
                                    : `ACCOUNT RESTRICTED: ${[
                                          user.banAliasCreation ? "Alias Link Creation" : "",
                                          user.banFileUpload ? "File Uploads" : "",
                                      ]
                                          .filter(Boolean)
                                          .join(" & ")} blocked.`}
                            </span>
                        </div>
                    )}

                    <div className="container flex-1 items-start md:grid md:grid-cols-[220px_minmax(0,1fr)] md:gap-8 lg:grid-cols-[240px_minmax(0,1fr)] lg:gap-12">
                        <aside className="fixed top-16 z-30 -ml-2 hidden h-[calc(100vh-4rem)] w-full shrink-0 overflow-y-auto border-r border-border/40 md:sticky md:block">
                            <div className="py-8 pr-6">
                                <DashboardNav />
                            </div>
                        </aside>
                        <main id="main-content" className="flex w-full flex-col overflow-hidden py-8">
                            <VaultGate>{children}</VaultGate>
                        </main>
                    </div>
                </div>
            </VaultProvider>
        </FileDropProvider>
    )
}
