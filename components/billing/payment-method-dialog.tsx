"use client"

import { CreditCard, Bitcoin } from "lucide-react"
import { isRedirectError } from "next/dist/client/components/redirect-error"
import { useTransition } from "react"
import { toast } from "sonner"

import { createCheckoutSession } from "@/actions/create-checkout-session"
import { createCryptoCheckout } from "@/actions/create-crypto-checkout"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import type { Promotion } from "@/config/promotions"

interface PaymentMethodDialogProps {
    open: boolean
    onOpenChange: (open: boolean) => void
    product: string
    tier: string
    /** Running promotion; its code is entered at Stripe (card) checkout only. */
    promotion?: Promotion | null
    /** Billing interval being purchased. Crypto supports both; defaults to yearly. */
    interval?: "monthly" | "yearly"
    /**
     * What the purchase does to a crypto plan that is still running. The server
     * refuses card checkout until that plan ends, so only crypto is offered.
     */
    cryptoPlan?: "renew" | "change"
}

const CHECKOUT_FAILED = "Couldn't start checkout. Please try again."

export function PaymentMethodDialog({
    open,
    onOpenChange,
    product,
    tier,
    promotion,
    interval = "yearly",
    cryptoPlan,
}: PaymentMethodDialogProps) {
    const [isCardPending, startCardTransition] = useTransition()
    const [isCryptoPending, startCryptoTransition] = useTransition()

    const handleCard = () => {
        startCardTransition(async () => {
            try {
                const result = await createCheckoutSession({
                    product: product as "bundle" | "alias" | "drop" | "form",
                    tier: tier as "plus" | "pro",
                    frequency: interval,
                })
                if (result?.error) {
                    toast.error(result.error)
                }
            } catch (error) {
                // The redirect to Stripe also arrives as a rejection.
                if (isRedirectError(error)) return
                toast.error(CHECKOUT_FAILED)
            }
        })
    }

    const handleCrypto = () => {
        startCryptoTransition(async () => {
            try {
                const result = await createCryptoCheckout({
                    product: product as "bundle" | "alias" | "drop" | "form",
                    tier: tier as "plus" | "pro",
                    interval,
                })
                if (result?.error) {
                    toast.error(result.error)
                }
            } catch (error) {
                // The redirect to the invoice also arrives as a rejection.
                if (isRedirectError(error)) return
                toast.error(CHECKOUT_FAILED)
            }
        })
    }

    const isPending = isCardPending || isCryptoPending

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="sm:max-w-md">
                <DialogHeader>
                    <DialogTitle>
                        {cryptoPlan === "renew"
                            ? "Renew with crypto"
                            : cryptoPlan === "change"
                              ? "Change plan"
                              : "Choose payment method"}
                    </DialogTitle>
                    <DialogDescription>
                        {cryptoPlan === "renew"
                            ? `The next ${interval === "monthly" ? "month" : "year"} is added to the end of your current plan. You can pay by card once that plan has ended.`
                            : cryptoPlan === "change"
                              ? "The new plan starts when your payment is confirmed. The time left on your current plan is converted by price and added to it. You can pay by card once your current plan has ended."
                              : `Select how you'd like to pay for your ${interval} plan.`}
                    </DialogDescription>
                </DialogHeader>
                {promotion && !cryptoPlan && (
                    <p className="rounded-lg border border-primary/20 bg-primary/5 px-3 py-2 text-sm text-muted-foreground">
                        {promotion.name}: enter{" "}
                        <span className="font-mono font-semibold text-foreground">{promotion.code}</span> on the card
                        checkout page for {promotion.percentOff}% off for {promotion.durationMonths} months. Crypto
                        payments aren&apos;t eligible.
                    </p>
                )}
                <div className="grid gap-3 pt-2">
                    {!cryptoPlan && (
                        <Button
                            variant="outline"
                            className="h-auto justify-start gap-4 p-4"
                            onClick={handleCard}
                            disabled={isPending}
                        >
                            <CreditCard className="h-5 w-5 shrink-0" />
                            <div className="text-left">
                                <p className="font-medium">{isCardPending ? "Loading..." : "Pay with Card"}</p>
                                <p className="text-sm font-normal text-muted-foreground">
                                    Credit or debit card via Stripe
                                </p>
                            </div>
                        </Button>
                    )}
                    <Button
                        variant="outline"
                        className="h-auto justify-start gap-4 p-4"
                        onClick={handleCrypto}
                        disabled={isPending}
                    >
                        <Bitcoin className="h-5 w-5 shrink-0" />
                        <div className="text-left">
                            <p className="font-medium">{isCryptoPending ? "Loading..." : "Pay with Crypto"}</p>
                            <p className="text-sm font-normal text-muted-foreground">
                                Bitcoin, Ethereum, and 100+ cryptocurrencies
                            </p>
                        </div>
                    </Button>
                </div>
            </DialogContent>
        </Dialog>
    )
}
