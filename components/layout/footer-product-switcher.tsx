"use client"

import { ChevronDown } from "lucide-react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { useEffect, useRef, useState } from "react"

import { Icons } from "@/components/shared/icons"
import { productOptions } from "@/config/navigation"
import { getProductContext, siteConfig } from "@/config/site"
import { cn } from "@/lib/utils"

export function FooterProductSwitcher() {
    const pathname = usePathname()
    const product = getProductContext(pathname)
    const config = siteConfig[product]
    const [open, setOpen] = useState(false)
    const dropdownRef = useRef<HTMLDivElement>(null)
    const triggerRef = useRef<HTMLButtonElement>(null)

    useEffect(() => {
        if (!open) return
        function handleClick(e: MouseEvent) {
            if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
                setOpen(false)
            }
        }
        function handleKeyDown(e: KeyboardEvent) {
            if (e.key !== "Escape") return
            setOpen(false)
            triggerRef.current?.focus()
        }
        document.addEventListener("mousedown", handleClick)
        document.addEventListener("keydown", handleKeyDown)
        return () => {
            document.removeEventListener("mousedown", handleClick)
            document.removeEventListener("keydown", handleKeyDown)
        }
    }, [open])

    return (
        <div className="relative" ref={dropdownRef}>
            <button
                ref={triggerRef}
                type="button"
                aria-expanded={open}
                onClick={() => setOpen((v) => !v)}
                className="inline-flex h-auto cursor-pointer items-center gap-2 bg-transparent p-0 hover:bg-transparent focus:bg-transparent"
            >
                <div className="rounded-lg bg-primary/10 p-1.5">
                    <Icons.logo className="h-5 w-5 text-primary" />
                </div>
                <span className="text-lg font-bold">
                    anon.li{config.productName && <span> {config.productName}</span>}
                </span>
                <ChevronDown
                    className={cn("h-4 w-4 text-muted-foreground transition-transform", open && "rotate-180")}
                />
            </button>
            {open && (
                <div className="absolute bottom-full left-0 z-50 mb-1.5">
                    <ul className="w-[280px] rounded-md border bg-popover p-2 text-popover-foreground shadow-lg">
                        {productOptions.map((option) => {
                            const Icon = option.icon
                            return (
                                <li key={option.id}>
                                    <Link
                                        href={option.href}
                                        onClick={() => setOpen(false)}
                                        className={cn(
                                            "flex items-center gap-3 rounded-lg p-3 leading-none no-underline transition-colors outline-none select-none hover:bg-accent hover:text-accent-foreground",
                                        )}
                                    >
                                        <div className="rounded-lg bg-muted p-2">
                                            <Icon className="h-4 w-4" />
                                        </div>
                                        <div className="flex-1">
                                            <div className="text-sm font-medium">
                                                {option.id === "default" ? "anon.li" : `anon.li ${option.name}`}
                                            </div>
                                            <p className="text-xs text-muted-foreground">{option.tagline}</p>
                                        </div>
                                    </Link>
                                </li>
                            )
                        })}
                    </ul>
                </div>
            )}
        </div>
    )
}
