import type { Metadata } from "next"
import { cookies } from "next/headers"
import { redirect } from "next/navigation"

import { sanitizeAuthCallbackUrl } from "@/lib/auth/safe-callback-url"
import { getSession } from "@/lib/auth/session"

import { LogoutButton } from "./logout-button"
import { TwoFactorVerifyForm } from "./verify-form"

export const metadata: Metadata = {
    title: "Verify 2FA",
    description: "Enter your two-factor authentication code",
}

const TWO_FACTOR_COOKIE_NAMES = ["better-auth.two_factor", "__Secure-better-auth.two_factor"] as const

async function hasPendingTwoFactorCookie() {
    const cookieStore = await cookies()
    return TWO_FACTOR_COOKIE_NAMES.some((name) => Boolean(cookieStore.get(name)?.value))
}

interface Verify2FAPageProps {
    searchParams: Promise<{ callbackUrl?: string | string[] }>
}

export default async function Verify2FAPage({ searchParams }: Verify2FAPageProps) {
    const { callbackUrl: rawCallbackUrl } = await searchParams
    // Only a same-origin allowlisted path survives; anything else is dropped so
    // the action falls back to its default destination.
    const callbackUrl =
        typeof rawCallbackUrl === "string" && rawCallbackUrl ? sanitizeAuthCallbackUrl(rawCallbackUrl) : undefined

    const session = await getSession()
    const pendingTwoFactor = await hasPendingTwoFactorCookie()
    if (!session && !pendingTwoFactor) {
        redirect(callbackUrl ? `/login?callbackUrl=${encodeURIComponent(callbackUrl)}` : "/login")
    }
    if (session && (!session.user.twoFactorEnabled || session.twoFactorVerified)) {
        redirect(callbackUrl ?? "/dashboard/alias")
    }

    return (
        <div className="relative container grid min-h-screen flex-col items-center justify-center bg-background lg:max-w-none lg:grid-cols-1 lg:px-0">
            <LogoutButton />
            <div className="duration-700 animate-in fade-in slide-in-from-bottom-4 lg:p-8">
                <div className="mx-auto flex w-full flex-col justify-center space-y-6 rounded-2xl border border-border/40 bg-card p-8 shadow-xl shadow-primary/5 sm:w-[440px] sm:p-10">
                    <div className="flex flex-col space-y-2 text-center">
                        <h1 className="font-serif text-2xl">Two-Factor Authentication</h1>
                        <p className="text-sm text-muted-foreground">
                            Enter the 6-digit code from your authenticator app
                        </p>
                    </div>
                    <TwoFactorVerifyForm callbackUrl={callbackUrl} />
                </div>
            </div>
        </div>
    )
}
