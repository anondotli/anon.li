"use client"

import { Shield } from "lucide-react"
import Link from "next/link"

import { Icons } from "@/components/shared/icons"
import { cn } from "@/lib/utils"

interface PageWrapperProps {
    children: React.ReactNode
    showBranding?: boolean
}

export function PageWrapper({ children, showBranding = true }: PageWrapperProps) {
    return (
        <div className="flex min-h-screen flex-col">
            {/* Subtle background */}
            <div className="fixed inset-0 -z-10 bg-background">
                <div className="absolute inset-0 bg-[linear-gradient(to_right,#80808008_1px,transparent_1px),linear-gradient(to_bottom,#80808008_1px,transparent_1px)] bg-[size:32px_32px]" />
                <div className="absolute top-0 right-0 h-[50%] w-[50%] rounded-full bg-primary/3 blur-[120px]" />
                <div className="absolute bottom-0 left-0 h-[40%] w-[40%] rounded-full bg-secondary/50 blur-[100px]" />
            </div>

            {/* Logo */}
            {showBranding && (
                <Link
                    href="/drop"
                    prefetch={false}
                    className="absolute top-6 left-6 z-50 flex items-center gap-2 rounded-full border border-border/50 bg-background/80 px-4 py-2 text-sm font-medium text-muted-foreground backdrop-blur-sm transition-colors hover:border-border hover:text-foreground"
                >
                    <Icons.logo className="h-4 w-4" />
                    <span className="font-serif text-lg">anon.li Drop</span>
                </Link>
            )}

            {/* On small screens the logo sits above the content, not beside it. */}
            <main
                id="main-content"
                className={cn("flex flex-1 items-center justify-center p-6", showBranding && "pt-24 sm:pt-6")}
            >
                {children}
            </main>

            {/* Footer — branded recipient pages double as an acquisition surface. */}
            {showBranding && (
                <footer className="space-y-1.5 py-4 text-center">
                    <p className="inline-flex items-center justify-center gap-1 text-xs text-muted-foreground">
                        Encrypted with <Shield className="relative -top-px h-3 w-3" /> AES-256-GCM · Powered by{" "}
                        <Link href="/" prefetch={false} className="transition-colors hover:text-foreground">
                            anon.li
                        </Link>
                    </p>
                    <p className="text-xs">
                        <Link
                            href="/drop"
                            prefetch={false}
                            className="font-medium text-primary/80 transition-colors hover:text-primary"
                        >
                            Share your own files securely - free &rarr;
                        </Link>
                    </p>
                </footer>
            )}
        </div>
    )
}
