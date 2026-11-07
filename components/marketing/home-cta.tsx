"use client"

import { ArrowRight } from "lucide-react"
import Link from "next/link"
import * as React from "react"

import { AuthDialog } from "@/components/auth"
import { Button, type ButtonProps } from "@/components/ui/button"
import type { AppSession } from "@/lib/auth/session"

interface HomeCTAProps {
    user: AppSession["user"] | null | undefined
    children?: React.ReactNode
    variant?: ButtonProps["variant"]
    size?: ButtonProps["size"]
    className?: string
}

export function HomeCTA({ user, children, variant = "default", size = "default", className }: HomeCTAProps) {
    const [open, setOpen] = React.useState(false)

    if (user) {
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
