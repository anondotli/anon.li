"use client"

import { ArrowRight } from "lucide-react"
import Link from "next/link"
import * as React from "react"

import { AuthDialog } from "@/components/auth"
import { Button, type ButtonProps } from "@/components/ui/button"
import { authClient } from "@/lib/auth/client"

interface HomeCTAProps {
    /** Label for signed-out visitors. */
    children?: React.ReactNode
    variant?: ButtonProps["variant"]
    size?: ButtonProps["size"]
    className?: string
}

// Reads the session in the browser so the pages that use it can be prerendered.
export function HomeCTA({ children, variant = "default", size = "default", className }: HomeCTAProps) {
    const { data: session } = authClient.useSession()
    const [open, setOpen] = React.useState(false)

    if (session?.user) {
        return (
            <Button asChild variant={variant} size={size} className={className}>
                <Link href="/dashboard/alias">
                    Go to Dashboard <ArrowRight className="ml-2 h-5 w-5" />
                </Link>
            </Button>
        )
    }

    return (
        <>
            <Button onClick={() => setOpen(true)} variant={variant} size={size} className={className}>
                {children}
            </Button>
            <AuthDialog
                open={open}
                onOpenChange={setOpen}
                description="Enter your email to continue to your dashboard."
            />
        </>
    )
}
