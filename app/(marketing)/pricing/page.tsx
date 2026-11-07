import type { Metadata } from "next"

import { buildOpenGraph } from "@/config/open-graph"
import { siteConfig } from "@/config/site"
import { getSession } from "@/lib/auth/session"
import { getPromotionForUser } from "@/lib/billing/promotions"
import { getPricingJsonLd } from "@/lib/billing/public-pricing"
import { getUserSubscriptionPlan } from "@/lib/billing/subscription"
import { prisma } from "@/lib/prisma"

import { PricingGrid } from "./grid"
import { PricingSummary } from "./pricing-summary"

export const metadata: Metadata = {
    title: siteConfig.pricing.metadata?.title,
    description: siteConfig.pricing.metadata?.description,
    openGraph: buildOpenGraph({
        title: siteConfig.pricing.metadata?.title as string,
        description: siteConfig.pricing.metadata?.description as string,
        url: siteConfig.pricing.url,
    }),
    alternates: {
        canonical: siteConfig.pricing.url,
    },
}

export default async function PricingPage() {
    const session = await getSession()

    let currentPlanId: string | null = null
    if (session?.user?.id) {
        const user = await prisma.user.findUnique({ where: { id: session.user.id } })
        if (user) {
            const subscriptionPlan = await getUserSubscriptionPlan(user)
            if (subscriptionPlan.isPaid) {
                currentPlanId = `${subscriptionPlan.product}_${subscriptionPlan.tier}`
            }
        }
    }

    // Hidden from paying customers, including team members whose seat is paid.
    const promotion = currentPlanId ? null : await getPromotionForUser(session?.user?.id)

    return (
        <>
            <PricingGrid user={session?.user || null} currentPlanId={currentPlanId} promotion={promotion} />
            <PricingSummary />
            <script
                suppressHydrationWarning
                type="application/ld+json"
                dangerouslySetInnerHTML={{ __html: JSON.stringify(getPricingJsonLd()) }}
            />
        </>
    )
}
