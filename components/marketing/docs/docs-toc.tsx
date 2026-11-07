"use client"

import { useEffect, useState } from "react"

import type { DocHeading } from "@/lib/content/heading-slug"
import { cn } from "@/lib/utils"

interface DocsTableOfContentsProps {
    /** From extractHeadings() — same slugger as the rendered heading ids. */
    headings: DocHeading[]
}

export function DocsTableOfContents({ headings }: DocsTableOfContentsProps) {
    const [activeId, setActiveId] = useState<string>("")

    useEffect(() => {
        if (headings.length === 0) return

        const observer = new IntersectionObserver(
            (entries) => {
                entries.forEach((entry) => {
                    if (entry.isIntersecting) {
                        setActiveId(entry.target.id)
                    }
                })
            },
            { rootMargin: "-80px 0% -80% 0%" },
        )

        headings.forEach(({ id }) => {
            const element = document.getElementById(id)
            if (element) observer.observe(element)
        })

        return () => observer.disconnect()
    }, [headings])

    if (headings.length === 0) {
        return null
    }

    return (
        <div className="hidden w-56 shrink-0 xl:block">
            <div className="sticky top-24 border-l border-border/40 pl-8">
                <h4 className="mb-4 text-sm font-medium tracking-wider text-muted-foreground uppercase">
                    On this page
                </h4>
                <nav className="space-y-1">
                    {headings.map((heading) => (
                        <a
                            key={heading.id}
                            href={`#${heading.id}`}
                            className={cn(
                                "block py-1 text-sm transition-colors duration-200",
                                heading.level === 3 && "pl-4",
                                activeId === heading.id
                                    ? "font-medium text-primary"
                                    : "text-muted-foreground hover:text-foreground",
                            )}
                        >
                            {heading.text}
                        </a>
                    ))}
                </nav>
            </div>
        </div>
    )
}
