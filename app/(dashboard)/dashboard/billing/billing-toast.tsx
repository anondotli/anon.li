"use client"

import { Loader2 } from "lucide-react"

import { useCheckoutReturn } from "@/hooks/use-checkout-return"

const ACTIVE_MESSAGE = {
    title: "Your plan is active",
    description: "Thank you for your purchase.",
}
const DELAYED_MESSAGE = {
    title: "Payment received, but your plan is still activating",
    description: "Refresh this page in a few minutes. You don't need to pay again.",
}

/** Handles the return from Stripe or the crypto checkout to /dashboard/billing. */
export function BillingToast({ subscribed }: { subscribed: boolean }) {
    const pending = useCheckoutReturn({
        path: "/dashboard/billing",
        subscribed,
        activeMessage: ACTIVE_MESSAGE,
        delayedMessage: DELAYED_MESSAGE,
    })

    if (!pending) return null

    return (
        <div
            role="status"
            className="mb-6 flex max-w-5xl items-center gap-3 rounded-xl border border-primary/20 bg-primary/5 px-4 py-3 text-sm"
        >
            <Loader2 className="h-4 w-4 shrink-0 animate-spin text-primary" />
            <span>Payment received. Your plan is activating. You don&apos;t need to pay again.</span>
        </div>
    )
}
