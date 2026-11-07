import { redirect } from "next/navigation"

import { getSession } from "@/lib/auth/session"
import { getCryptoIntervalForStripePriceId } from "@/lib/billing/crypto-prices"
import { getUserSubscriptionPlan } from "@/lib/billing/subscription"
import { prisma } from "@/lib/prisma"
import { getReferralStats, REFERRAL_REWARD_DAYS } from "@/lib/services/referral"

import { BillingContent } from "./billing-content"
import { BillingToast } from "./billing-toast"

export default async function BillingPage() {
    const session = await getSession()
    if (!session?.user?.id) redirect("/login")

    const user = await prisma.user.findUnique({
        where: { id: session.user.id },
        select: { id: true },
    })

    if (!user) redirect("/login")

    const subscriptionPlan = await getUserSubscriptionPlan(user)
    const currentTier = subscriptionPlan.tier

    const isExpired = Boolean(subscriptionPlan.isExpired)

    const subscriptionStatus = isExpired
        ? ("past_due" as const)
        : subscriptionPlan.isCanceled
          ? ("canceled" as const)
          : subscriptionPlan.isPaid
            ? ("active" as const)
            : undefined

    const currentPeriodEnd = subscriptionPlan.stripeCurrentPeriodEnd
        ? new Date(subscriptionPlan.stripeCurrentPeriodEnd)
        : undefined

    const referral = await getReferralStats(session.user.id)

    // Derive the billing UI from the subscription actually in force, not the
    // sticky user.paymentMethod: a former crypto payer who now pays by card
    // must get the Stripe "Manage" flow, not crypto renewal.
    const paymentMethod = subscriptionPlan.provider === "crypto" ? "crypto" : "card"

    // Crypto has no recurring billing: renewal is a fresh checkout. Offer the
    // same interval the subscriber last paid for instead of silently switching
    // them to yearly. Unknown/absent price ids fall back to yearly (every
    // pre-interval-support crypto subscription was yearly).
    const renewalInterval =
        paymentMethod === "crypto" && subscriptionPlan.providerPriceId
            ? (getCryptoIntervalForStripePriceId(subscriptionPlan.providerPriceId) ?? "yearly")
            : "yearly"

    return (
        <>
            <BillingToast />
            <BillingContent
                currentTier={currentTier}
                subscriptionStatus={subscriptionStatus}
                currentPeriodEnd={currentPeriodEnd}
                paymentMethod={paymentMethod}
                product={subscriptionPlan.product}
                renewalInterval={renewalInterval}
                referral={{
                    successfulReferrals: referral.successfulReferrals,
                    plusUntil: referral.plusUntil ? referral.plusUntil.toISOString() : null,
                    plusActive: referral.plusActive,
                    rewardDays: REFERRAL_REWARD_DAYS,
                }}
            />
        </>
    )
}
