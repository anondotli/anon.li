import { AdminHeader } from "@/components/admin/admin-header"
import { AdminNav } from "@/components/admin/admin-nav"
import { AdminCommandPalette } from "@/components/admin/command-palette"
import { requireAdminPage } from "@/lib/auth/page-guard"

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
    await requireAdminPage()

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
                    <p className="mt-8 text-xs text-muted-foreground">Dates and times are in UTC.</p>
                </main>
            </div>
        </div>
    )
}
