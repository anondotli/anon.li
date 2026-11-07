"use client"

import { AlertTriangle, Clock, Shield, Ban, ArrowRight } from "lucide-react"
import Link from "next/link"

import { Button } from "@/components/ui/button"

import { PageWrapper } from "./page-wrapper"

interface ErrorState {
    icon: React.ElementType
    iconColor: string
    bgColor: string
    title: string
    description: string
}

function getErrorState(error: string): ErrorState {
    const lower = error.toLowerCase()

    if (lower.includes("expired") || lower.includes("expir")) {
        return {
            icon: Clock,
            iconColor: "text-amber-600 dark:text-amber-400",
            bgColor: "bg-amber-500/10",
            title: "Link Expired",
            description:
                "This drop has expired and the files are no longer available. The sender can create a new drop if needed.",
        }
    }

    if (lower.includes("download limit") || lower.includes("max download")) {
        return {
            icon: Shield,
            iconColor: "text-amber-600 dark:text-amber-400",
            bgColor: "bg-amber-500/10",
            title: "Download Limit Reached",
            description:
                "This drop has reached its maximum number of downloads. Contact the sender if you need access.",
        }
    }

    if (lower.includes("taken down") || lower.includes("removed") || lower.includes("violation")) {
        return {
            icon: Ban,
            iconColor: "text-destructive",
            bgColor: "bg-destructive/10",
            title: "Content Removed",
            description: "This drop has been removed for violating our terms of service.",
        }
    }

    if (lower.includes("deleted")) {
        return {
            icon: AlertTriangle,
            iconColor: "text-muted-foreground",
            bgColor: "bg-secondary/50",
            title: "Drop Deleted",
            description: "The sender has deleted this drop. The files are no longer available.",
        }
    }

    if (lower.includes("not found")) {
        return {
            icon: AlertTriangle,
            iconColor: "text-red-500",
            bgColor: "bg-secondary/50",
            title: "Drop Not Found",
            description:
                "This drop doesn't exist or the link may be incorrect. Check that you have the full URL including the key.",
        }
    }

    // Generic fallback
    return {
        icon: AlertTriangle,
        iconColor: "text-destructive",
        bgColor: "bg-destructive/10",
        title: "File Unavailable",
        description: error,
    }
}

export function ErrorView({ error }: { error: string }) {
    const state = getErrorState(error)
    const Icon = state.icon

    return (
        <PageWrapper>
            <div className="w-full max-w-sm text-center duration-300 animate-in zoom-in-95">
                <div className={`mx-auto mb-6 h-16 w-16 rounded-2xl ${state.bgColor} flex items-center justify-center`}>
                    <Icon className={`h-8 w-8 ${state.iconColor}`} />
                </div>
                <h1 className="mb-2 font-serif text-2xl font-medium">{state.title}</h1>
                <p className="mb-8 text-muted-foreground">{state.description}</p>
                <div className="flex items-center justify-center gap-3">
                    <Button asChild className="h-11 rounded-full px-6">
                        <Link href="/drop/upload" prefetch={false}>
                            Send a Drop
                            <ArrowRight className="ml-2 h-4 w-4" />
                        </Link>
                    </Button>
                    <Button variant="outline" asChild className="h-11 rounded-full px-6">
                        <Link href="/" prefetch={false}>
                            Home
                        </Link>
                    </Button>
                </div>
            </div>
        </PageWrapper>
    )
}
