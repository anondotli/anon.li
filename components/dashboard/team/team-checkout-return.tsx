"use client"

import { Loader2 } from "lucide-react"

import { useCheckoutReturn } from "@/hooks/use-checkout-return"

const ACTIVE_MESSAGE = {
    title: "Team plan active!",
    description: "Thank you for your purchase. Your seats are ready — invite your teammates.",
}
const DELAYED_MESSAGE = {
    title: "Payment received — your team plan is still activating",
    description: "This can take a minute. Refresh the page shortly to see your seats.",
}

/** Team counterpart of the personal BillingToast: handles the Stripe return to /dashboard/team. */
export function TeamCheckoutReturn({ subscribed }: { subscribed: boolean }) {
    const pending = useCheckoutReturn({
        path: "/dashboard/team",
        subscribed,
        activeMessage: ACTIVE_MESSAGE,
        delayedMessage: DELAYED_MESSAGE,
    })

    if (!pending) return null

    return (
        <div
            role="status"
            className="mb-6 flex items-center gap-3 rounded-xl border border-primary/20 bg-primary/5 px-4 py-3 text-sm"
        >
            <Loader2 className="h-4 w-4 shrink-0 animate-spin text-primary" />
            <span>Finishing your checkout — your team plan activates as soon as Stripe confirms the payment.</span>
        </div>
    )
}
