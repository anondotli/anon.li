"use client"

import { useRouter } from "next/navigation"
import { useState } from "react"
import { toast } from "sonner"

import { activateHeldCryptoPayment } from "@/actions/admin"
import { ConfirmDialog } from "@/components/admin/confirm-dialog"
import { Button } from "@/components/ui/button"

/**
 * "Activate held crypto payment" for a payment parked in `needs_review`,
 * either because the user still had a live card subscription or because they
 * changed crypto plans and the old plan's price is unknown. The reason is only
 * in the error log and PostHog, so the dialog has to explain both.
 */
export function HeldCryptoPaymentAction({ paymentId }: { paymentId: string }) {
    const router = useRouter()
    const [open, setOpen] = useState(false)
    const [loading, setLoading] = useState(false)

    const handleActivate = async () => {
        setLoading(true)
        try {
            const result = await activateHeldCryptoPayment(paymentId)
            if (result.error) {
                throw new Error(result.error)
            }
            toast.success("Crypto payment activated")
            setOpen(false)
            router.refresh()
        } catch (error) {
            toast.error(error instanceof Error ? error.message : "Failed to activate payment")
        } finally {
            setLoading(false)
        }
    }

    return (
        <>
            <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
                Activate
            </Button>
            <ConfirmDialog
                open={open}
                onOpenChange={setOpen}
                title="Activate Held Crypto Payment"
                description={
                    <>
                        <span className="block">The error log and PostHog show why this payment was held.</span>
                        <span className="mt-2 block">
                            <code>subscription_conflict</code>: the user still had a card subscription. Cancel it in
                            Stripe first, or set it to cancel at period end. Otherwise the user is billed twice.
                        </span>
                        <span className="mt-2 block">
                            <code>plan_change_unpriced</code>: the user changed crypto plans and the price of the old
                            plan is unknown. Activating keeps all of the remaining time on the new plan.
                        </span>
                        <span className="mt-2 block">
                            The plan starts now. Time left on a running crypto plan is added to it, converted by price
                            when the plan changed and both prices are known.
                        </span>
                    </>
                }
                confirmLabel="Activate"
                variant="default"
                onConfirm={handleActivate}
                loading={loading}
            />
        </>
    )
}
