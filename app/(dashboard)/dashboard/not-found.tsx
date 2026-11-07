import { ArrowLeft } from "lucide-react"
import Link from "next/link"

import { Button } from "@/components/ui/button"

export default function DashboardNotFound() {
    return (
        <div className="flex flex-col items-center justify-center py-24 text-center">
            <span
                className="mb-4 font-serif text-7xl font-medium tracking-tighter text-primary/20 select-none"
                aria-hidden="true"
            >
                404
            </span>
            <h1 className="mb-2 font-serif text-2xl font-medium tracking-tight">Page not found</h1>
            <p className="mb-8 max-w-sm font-light text-muted-foreground">
                This page doesn&apos;t exist. Check the URL or go back to your dashboard.
            </p>
            <Button asChild variant="outline" className="rounded-full">
                <Link href="/dashboard/alias">
                    <ArrowLeft className="mr-2 h-4 w-4" />
                    Back to Dashboard
                </Link>
            </Button>
        </div>
    )
}
