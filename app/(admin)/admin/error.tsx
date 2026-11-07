"use client"

import { AlertTriangle, RefreshCw, ArrowLeft } from "lucide-react"
import Link from "next/link"
import { useEffect } from "react"

import { Button } from "@/components/ui/button"
import { createLogger } from "@/lib/logger"

const logger = createLogger("AdminError")

export default function AdminError({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
    useEffect(() => {
        logger.error("Unhandled error", error)
    }, [error])

    return (
        <div className="flex min-h-[60vh] flex-col items-center justify-center px-4">
            <div className="max-w-md space-y-6 text-center">
                <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-destructive/10">
                    <AlertTriangle className="h-8 w-8 text-destructive" />
                </div>

                <div className="space-y-2">
                    <h1 className="font-serif text-2xl font-medium">Something went wrong</h1>
                    <p className="text-muted-foreground">An error occurred in the admin panel. Please try again.</p>
                </div>

                {error.digest && <p className="font-mono text-xs text-muted-foreground">Error ID: {error.digest}</p>}

                <div className="flex flex-col justify-center gap-3 sm:flex-row">
                    <Button onClick={retry} variant="default" className="gap-2">
                        <RefreshCw className="h-4 w-4" />
                        Try again
                    </Button>
                    <Button asChild variant="outline" className="gap-2">
                        <Link href="/admin">
                            <ArrowLeft className="h-4 w-4" />
                            Back to Admin
                        </Link>
                    </Button>
                </div>
            </div>
        </div>
    )
}
