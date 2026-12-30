import { cookies } from "next/headers"
import { redirect } from "next/navigation"

import { requiresTwoFactorChallenge } from "@/lib/auth/access-policy"
import { sanitizeAuthCallbackUrl } from "@/lib/auth/safe-callback-url"
import { getSession } from "@/lib/auth/session"
import { getReferralRewardPreview } from "@/lib/services/referral"

import { RegisterPageContent } from "./register-content"

export const metadata = {
    title: "Register",
    description: "Create an account",
}

interface RegisterPageProps {
    searchParams: Promise<{ ref?: string; callbackUrl?: string | string[] }>
}

export default async function RegisterPage({ searchParams }: RegisterPageProps) {
    const { ref, callbackUrl } = await searchParams
    const session = await getSession()
    if (session) {
        // Already signed in: honor a pending callback, after any 2FA challenge
        // the session still owes (same as /login).
        const destination = sanitizeAuthCallbackUrl(typeof callbackUrl === "string" ? callbackUrl : null)
        if (requiresTwoFactorChallenge(session)) {
            redirect(`/2fa?callbackUrl=${encodeURIComponent(destination)}`)
        }
        redirect(destination)
    }

    // Surface the referral reward before the account exists. The first-touch
    // `anonli_ref` cookie covers visitors who browsed elsewhere first; the `?ref`
    // param covers a direct landing on /register, where middleware has only just
    // set the cookie on the response (so it isn't in the request yet).
    const cookieStore = await cookies()
    const preview = await getReferralRewardPreview(ref ?? cookieStore.get("anonli_ref")?.value)

    return <RegisterPageContent referralRewardDays={preview?.rewardDays ?? null} />
}
