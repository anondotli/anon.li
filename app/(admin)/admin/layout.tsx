import { notFound, redirect } from "next/navigation"

import { AdminHeader } from "@/components/admin/admin-header"
import { AdminNav } from "@/components/admin/admin-nav"
import { AdminCommandPalette } from "@/components/admin/command-palette"
import { getSession } from "@/lib/auth/session"
import { getAdminAccessUser } from "@/lib/data/admin/users"

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
    const session = await getSession()

    // Return 404 if not logged in - hide admin existence
    if (!session?.user?.id) {
        notFound()
    }

    // Always verify from database for admin pages
    const user = await getAdminAccessUser(session.user.id)

    // Return 404 if not admin - hide admin existence
    if (!user?.isAdmin || user.banned) {
        notFound()
    }

    if (session.user.twoFactorEnabled && !session.twoFactorVerified) {
        notFound()
    }

    // Admin is 2FA-enforced: an admin without 2FA enrolled is sent to enable it
    // (the user is already confirmed as an admin, so this leaks nothing).
    if (!session.user.twoFactorEnabled) {
        redirect("/dashboard/settings?required=admin-2fa#two-factor")
    }

    return (
        <div className="flex min-h-screen flex-col bg-background">
            <AdminHeader />
            <AdminCommandPalette />
            <div className="container flex-1 items-start md:grid md:grid-cols-[220px_minmax(0,1fr)] md:gap-8 lg:grid-cols-[240px_minmax(0,1fr)] lg:gap-12">
                <aside className="fixed top-16 z-30 -ml-2 hidden h-[calc(100vh-4rem)] w-full shrink-0 overflow-y-auto border-r border-border/40 md:sticky md:block">
                    <div className="py-8 pr-6">
                        <AdminNav />
                    </div>
                </aside>
                <main id="main-content" className="flex w-full flex-col overflow-hidden py-8">
                    {children}
                </main>
            </div>
        </div>
    )
}
