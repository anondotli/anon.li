"use client"

import { ChevronRight, Menu, X } from "lucide-react"
import Link from "next/link"
import { useState } from "react"

import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

interface SidebarSection {
    title: string
    items: {
        title: string
        href: string
        matchPath?: string
    }[]
}

interface DocsSidebarProps {
    sections: SidebarSection[]
    currentPath: string
}

interface SidebarContentProps {
    sections: SidebarSection[]
    currentPath: string
    onMobileClose?: () => void
}

function SidebarContent({ sections, currentPath, onMobileClose }: SidebarContentProps) {
    const isActive = (href: string) => href === currentPath

    return (
        <nav className="space-y-8">
            {sections.map((section) => (
                <div key={section.title}>
                    <h3 className="mb-3 px-3 text-sm font-medium tracking-wider text-muted-foreground uppercase">
                        {section.title}
                    </h3>
                    <ul className="space-y-1">
                        {section.items.map((item) => (
                            <li key={item.href}>
                                <Link
                                    href={item.href}
                                    onClick={onMobileClose}
                                    className={cn(
                                        "flex items-center rounded-lg px-3 py-2 text-sm transition-all duration-200",
                                        isActive(item.href)
                                            ? "bg-primary/10 font-medium text-primary"
                                            : "text-muted-foreground hover:bg-secondary/60 hover:text-foreground",
                                    )}
                                >
                                    {isActive(item.href) && (
                                        <ChevronRight className="mr-1.5 h-3.5 w-3.5 text-primary" />
                                    )}
                                    <span className={cn(!isActive(item.href) && "ml-5")}>{item.title}</span>
                                </Link>
                            </li>
                        ))}
                    </ul>
                </div>
            ))}

            <div className="border-t border-border/40 pt-4">
                <Link
                    href="/docs"
                    className="flex items-center rounded-lg px-3 py-2 text-sm text-muted-foreground transition-colors hover:bg-secondary/60 hover:text-foreground"
                >
                    ← All Documentation
                </Link>
            </div>
        </nav>
    )
}

export function DocsSidebar({ sections, currentPath }: DocsSidebarProps) {
    const [mobileOpen, setMobileOpen] = useState(false)

    return (
        <>
            {/* Mobile toggle */}
            <div className="mb-4 md:hidden">
                <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setMobileOpen(!mobileOpen)}
                    className="w-full justify-between"
                >
                    <span>Documentation Menu</span>
                    {mobileOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
                </Button>
            </div>

            {/* Mobile sidebar */}
            {mobileOpen && (
                <div className="mb-6 rounded-xl border border-border/40 bg-card/50 p-4 backdrop-blur-sm md:hidden">
                    <SidebarContent
                        sections={sections}
                        currentPath={currentPath}
                        onMobileClose={() => setMobileOpen(false)}
                    />
                </div>
            )}

            {/* Desktop sidebar */}
            <aside className="hidden w-64 shrink-0 md:block">
                <div className="sticky top-24 pr-4">
                    <SidebarContent sections={sections} currentPath={currentPath} />
                </div>
            </aside>
        </>
    )
}
