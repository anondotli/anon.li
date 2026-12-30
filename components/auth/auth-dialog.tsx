"use client"

import Link from "next/link"
import * as React from "react"

import { LoginForm } from "@/components/auth/login-form"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"

interface AuthDialogProps {
    open: boolean
    onOpenChange: (open: boolean) => void
    description?: string
}

export function AuthDialog({ open, onOpenChange, description = "Enter your email to continue." }: AuthDialogProps) {
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="sm:max-w-[425px]">
                <DialogHeader>
                    <DialogTitle className="text-center">Sign in to anon.li</DialogTitle>
                    <DialogDescription className="text-center">{description}</DialogDescription>
                </DialogHeader>
                <LoginForm />
                <p className="mt-4 px-8 text-center text-sm text-muted-foreground">
                    By clicking continue, you agree to our{" "}
                    <Link href="/terms" className="underline underline-offset-4 hover:text-primary">
                        Terms of Service
                    </Link>{" "}
                    and{" "}
                    <Link href="/privacy" className="underline underline-offset-4 hover:text-primary">
                        Privacy Policy
                    </Link>
                    .
                </p>
            </DialogContent>
        </Dialog>
    )
}
