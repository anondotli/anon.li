"use client"

import { isRedirectError } from "next/dist/client/components/redirect-error"
import Link from "next/link"
import { useState, useTransition } from "react"
import { toast } from "sonner"

import { createSubscriptionChangeSession } from "@/actions/create-portal-session"
import { PaymentMethodDialog } from "@/components/billing"
import { Button } from "@/components/ui/button"
import type { Promotion } from "@/config/promotions"
import { analytics } from "@/lib/analytics/events"
import type { AppSession } from "@/lib/auth/session"

const TIER_NAMES: Record<string, string> = { free: "Free", plus: "Plus", pro: "Pro" }

interface PricingActionProps {
    user: AppSession["user"] | null | undefined
    /** Full plan ID, e.g. "bundle_plus" */
    planId: string
    isYearly?: boolean
    className?: string
    /** Full plan ID of the user's current plan (e.g. "bundle_plus") */
    currentPlanId?: string | null
    /** Running promotion to remind the buyer about in the payment-method dialog */
    promotion?: Promotion | null
}

export function PricingAction({ user, planId, isYearly, className, currentPlanId, promotion }: PricingActionProps) {
    const [isPending, startTransition] = useTransition()
    const [showPaymentDialog, setShowPaymentDialog] = useState(false)

    const [product, tier] = planId.split("_") as [string, string]
    const displayName = TIER_NAMES[tier] ?? tier
    const isFree = tier === "free"

    // Not logged in: Redirect to register with product intent
    if (!user) {
        return (
            <Button variant={isFree ? "outline" : "default"} size="lg" className={className} asChild>
                <Link href={`/register?from=${product}`}>Start with {displayName}</Link>
            </Button>
        )
    }

    // Logged in: Handle plans

    const isCurrentPlan = currentPlanId ? planId === currentPlanId : isFree

    if (isCurrentPlan) {
        return (
            <Button
                disabled
                variant="outline"
                size="lg"
                className={`${className} border-transparent bg-muted text-muted-foreground`}
            >
                Current Plan
            </Button>
        )
    }

    if (tier === "plus" || tier === "pro") {
        // Existing paid subscribers can't open a second checkout (the server rejects
        // it), so route plan changes through Stripe's portal update flow instead of
        // erroring. New subscribers fall through to the checkout path below.
        const hasActivePaidSub = Boolean(currentPlanId)

        if (hasActivePaidSub) {
            const handleChange = () => {
                analytics.upgradeClicked(product, tier)
                startTransition(async () => {
                    try {
                        const result = await createSubscriptionChangeSession({
                            product: product as "bundle" | "alias" | "drop" | "form",
                            tier: tier as "plus" | "pro",
                            frequency: isYearly ? "yearly" : "monthly",
                        })
                        if (result?.status === "error") {
                            toast.error(result.message)
                        }
                    } catch (error) {
                        // The redirect to Stripe also arrives as a rejection.
                        if (isRedirectError(error)) return
                        toast.error("Couldn't start the plan change. Please try again.")
                    }
                })
            }

            return (
                <Button onClick={handleChange} disabled={isPending} size="lg" className={className}>
                    {isPending ? "Loading..." : `Switch to ${displayName}`}
                </Button>
            )
        }

        const handleUpgrade = () => {
            analytics.upgradeClicked(product, tier)
            // Both intervals offer the payment-method choice: crypto supports
            // monthly and yearly alike (WS2: crypto was yearly-only before).
            setShowPaymentDialog(true)
        }

        return (
            <>
                <Button onClick={handleUpgrade} disabled={isPending} size="lg" className={className}>
                    {isPending ? "Loading..." : `Upgrade to ${displayName}`}
                </Button>
                <PaymentMethodDialog
                    open={showPaymentDialog}
                    onOpenChange={setShowPaymentDialog}
                    product={product}
                    tier={tier}
                    promotion={promotion}
                    interval={isYearly ? "yearly" : "monthly"}
                />
            </>
        )
    }

    return null
}
