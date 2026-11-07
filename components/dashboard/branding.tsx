"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"

export function DashboardBranding() {
    const pathname = usePathname()

    // Determine the section name based on path
    let sectionName = "Dashboard"
    if (pathname.startsWith("/dashboard/form")) {
        sectionName = "Form"
    } else if (pathname.startsWith("/dashboard/drop")) {
        sectionName = "Drop"
    } else if (pathname.startsWith("/dashboard/alias")) {
        sectionName = "Alias"
    } else if (pathname.startsWith("/dashboard/domains")) {
        sectionName = "Domains"
    } else if (pathname.startsWith("/dashboard/usage")) {
        sectionName = "Usage"
    } else if (pathname.startsWith("/dashboard/api-keys")) {
        sectionName = "API Keys"
    } else if (pathname.startsWith("/dashboard/billing")) {
        sectionName = "Billing"
    } else if (pathname.startsWith("/dashboard/settings")) {
        sectionName = "Settings"
    }

    return (
        <div className="mr-4 flex items-center md:mr-6">
            <Link href="/" className="mr-2 transition-opacity hover:opacity-80">
                <span className="text-lg font-bold tracking-tight md:text-xl">anon.li</span>
            </Link>
            <span className="font-serif text-lg font-medium tracking-tight text-muted-foreground md:text-xl">
                / {sectionName}
            </span>
        </div>
    )
}
