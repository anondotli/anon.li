"use client"

import { ChevronDown, ChevronRight } from "lucide-react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { useState } from "react"

import { cn } from "@/lib/utils"

import { navGroups, isNavItemActive, type NavGroup } from "./nav-config"

function AdminNavGroup({ group }: { group: NavGroup }) {
    const pathname = usePathname()
    const [isOpen, setIsOpen] = useState(group.defaultOpen ?? true)

    const hasActiveItem = group.items.some((item) => isNavItemActive(pathname, item.href))

    return (
        <div className="mb-4">
            <button
                onClick={() => setIsOpen(!isOpen)}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-xs font-semibold tracking-wider text-muted-foreground/70 uppercase transition-colors hover:text-muted-foreground"
            >
                {isOpen ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
                {group.title}
                {!isOpen && hasActiveItem && <span className="ml-auto h-1.5 w-1.5 rounded-full bg-destructive" />}
            </button>

            {isOpen && (
                <nav className="mt-1 flex flex-col gap-0.5">
                    {group.items.map((item) => {
                        const isActive = isNavItemActive(pathname, item.href)

                        return (
                            <Link
                                key={item.href}
                                href={item.href}
                                aria-current={isActive ? "page" : undefined}
                                className={cn(
                                    "group relative flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors",
                                    isActive
                                        ? "bg-destructive/10 font-medium text-destructive"
                                        : "text-muted-foreground hover:bg-muted hover:text-foreground",
                                )}
                            >
                                {isActive && (
                                    <span className="absolute top-1/2 left-0 h-5 w-0.5 -translate-y-1/2 rounded-full bg-destructive" />
                                )}
                                <item.icon className="h-4 w-4" />
                                {item.title}
                            </Link>
                        )
                    })}
                </nav>
            )}
        </div>
    )
}

export function AdminNav() {
    return (
        <div className="flex flex-col">
            {navGroups.map((group) => (
                <AdminNavGroup key={group.title} group={group} />
            ))}
        </div>
    )
}
