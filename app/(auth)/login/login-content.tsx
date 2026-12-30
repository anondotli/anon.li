"use client"

import Link from "next/link"
import { useSearchParams } from "next/navigation"
import { useState } from "react"

import { LoginForm } from "@/components/auth"
import { Icons } from "@/components/shared/icons"

import { getAuthDestination, getAuthPageHref } from "../auth-links"

/** What the `error` code of a failed magic link or social sign-in means. The code itself is never shown. */
const SIGN_IN_ERRORS = new Map([
    ["INVALID_TOKEN", "This sign-in link has expired or was already used. Enter your email to get a new one."],
    ["failed_to_create_user", "We couldn't create your account. Wait a few minutes, then try again."],
    ["unable_to_create_user", "We couldn't create your account. Wait a few minutes, then try again."],
    ["access_denied", "Sign-in was canceled. Try again, or enter your email to get a magic link."],
    [
        "account_not_linked",
        "An account with that email address already exists. Enter it below to get a magic link instead.",
    ],
    ["ACCOUNT_DELETION_PENDING", "This account is being deleted, so you can't sign in to it."],
])
const UNKNOWN_SIGN_IN_ERROR = "Sign-in didn't work. Please try again."

export function LoginPageContent() {
    const [emailSent, setEmailSent] = useState(false)
    const searchParams = useSearchParams()
    const errorCode = searchParams.get("error")

    return (
        <div className="flex min-h-svh flex-col items-center justify-center px-4 py-24">
            <div className="w-full max-w-sm">
                {!emailSent && (
                    <div className="mb-8 flex flex-col items-center gap-4">
                        <Link href="/" className="rounded-lg bg-primary/10 p-2 transition-colors hover:bg-primary/15">
                            <Icons.logo className="h-6 w-6 text-primary" />
                        </Link>
                        <div className="text-center">
                            <h1 className="text-2xl font-semibold tracking-tight">Welcome back</h1>
                            <p className="mt-1 text-sm text-muted-foreground">
                                Continue with a magic link or social sign-in
                            </p>
                        </div>
                    </div>
                )}
                <LoginForm
                    mode="login"
                    onEmailSentChange={setEmailSent}
                    callbackUrl={getAuthDestination(searchParams)}
                    initialError={errorCode ? (SIGN_IN_ERRORS.get(errorCode) ?? UNKNOWN_SIGN_IN_ERROR) : null}
                />
                {!emailSent && (
                    <p className="mt-6 text-center text-sm text-muted-foreground">
                        Don&apos;t have an account?{" "}
                        <Link
                            href={getAuthPageHref("/register", searchParams)}
                            className="font-medium text-primary hover:underline"
                        >
                            Sign up
                        </Link>
                    </p>
                )}
            </div>
        </div>
    )
}
