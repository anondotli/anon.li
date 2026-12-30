"use client"

import { AlertTriangle, ArrowLeft, Home, RefreshCw } from "lucide-react"
import Link from "next/link"
import { useEffect } from "react"

import { Button } from "@/components/ui/button"
import { createLogger } from "@/lib/logger"
import { cn } from "@/lib/utils"

/** The props Next.js passes to every error.tsx. */
export interface RouteErrorProps {
    error: Error & { digest?: string }
    retry: () => void
}

interface RouteErrorViewProps extends RouteErrorProps {
    /** Logger scope that names the failed route. */
    scope: string
    title?: string
    description?: string
    /** Where to go instead; null when the surrounding layout already offers that. */
    back?: { href: string; label: string } | null
    /** Larger type, for pages outside the user dashboard. */
    fullPage?: boolean
}

/** Shared body of the error.tsx files. */
export function RouteError({
    error,
    retry,
    scope,
    title = "Something went wrong",
    description = "Something went wrong loading this section. Please try again.",
    back = { href: "/dashboard", label: "Dashboard" },
    fullPage = false,
}: RouteErrorViewProps) {
    useEffect(() => {
        createLogger(scope).error("Unhandled error", error)
    }, [error, scope])

    const BackIcon = back?.href === "/" ? Home : ArrowLeft
    const buttonSize = fullPage ? "default" : "sm"

    return (
        <div
            role="alert"
            className={cn("flex flex-col items-center justify-center px-4", fullPage ? "min-h-[60vh]" : "min-h-[40vh]")}
        >
            <div className="max-w-md space-y-6 text-center">
                <div
                    className={cn(
                        "mx-auto flex items-center justify-center rounded-full bg-destructive/10",
                        fullPage ? "h-16 w-16" : "h-12 w-12",
                    )}
                >
                    <AlertTriangle className={cn("text-destructive", fullPage ? "h-8 w-8" : "h-6 w-6")} />
                </div>

                <div className="space-y-2">
                    <h1 className={cn("font-medium", fullPage ? "font-serif text-2xl" : "text-xl")}>{title}</h1>
                    <p className={cn("text-muted-foreground", !fullPage && "text-sm")}>{description}</p>
                </div>

                {error.digest && <p className="font-mono text-xs text-muted-foreground">Error ID: {error.digest}</p>}

                <div className="flex flex-col justify-center gap-3 sm:flex-row">
                    <Button onClick={retry} size={buttonSize}>
                        <RefreshCw />
                        Try again
                    </Button>
                    {back && (
                        <Button asChild variant="outline" size={buttonSize}>
                            <Link href={back.href}>
                                <BackIcon />
                                {back.label}
                            </Link>
                        </Button>
                    )}
                </div>
            </div>
        </div>
    )
}
