"use client"

import Link from "next/link"
import { useState } from "react"

import { PaymentMethodDialog } from "@/components/billing"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardTitle } from "@/components/ui/card"
import { formatDate } from "@/lib/format"

import { ManageSubscriptionButton } from "./manage-button"

interface SubscriptionSummaryProps {
    planId: string
    status?: string
    currentPeriodEnd?: Date
    paymentMethod?: string
    product?: string
    /** Interval to preselect in the crypto renewal dialog. */
    interval?: "monthly" | "yearly"
}

function getPricingHref(product?: string) {
    if (product === "alias") return "/pricing?alias"
    if (product === "drop") return "/pricing?drop"
    return "/pricing"
}

export function SubscriptionSummary({
    planId,
    status,
    currentPeriodEnd,
    paymentMethod,
    product,
    interval,
}: SubscriptionSummaryProps) {
    const [showRenewDialog, setShowRenewDialog] = useState(false)
    const isPro = planId === "pro"
    const isPlus = planId === "plus"
    const isPaid = isPro || isPlus
    const isCrypto = paymentMethod === "crypto"
    // A card payment failed: paid features are suspended until it is fixed.
    const isPastDue = isPaid && status === "past_due"

    const formatDateStr = (date?: Date) => {
        if (!date) return "N/A"
        return formatDate(date)
    }

    // Capture current time once on mount to avoid impure Date.now() during render
    const [now] = useState(() => Date.now())

    // Check if within 30 days of expiry for renewal urgency
    const daysUntilExpiry = currentPeriodEnd
        ? Math.ceil((new Date(currentPeriodEnd).getTime() - now) / (1000 * 60 * 60 * 24))
        : null
    const showRenewalUrgency =
        isCrypto && isPaid && daysUntilExpiry !== null && daysUntilExpiry <= 30 && daysUntilExpiry > 0

    return (
        <>
            <Card className="overflow-hidden rounded-3xl border-border/40 shadow-sm">
                <div className="border-b border-border/40 bg-secondary/30 p-8 pb-6">
                    <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
                        <div>
                            <CardTitle className="mb-2 font-serif text-2xl font-medium">Your Subscription</CardTitle>
                            <p className="font-light text-muted-foreground">Current plan and billing status</p>
                        </div>
                        {!isPaid && (
                            <Button
                                asChild
                                variant="default"
                                className="w-full rounded-full bg-primary px-6 text-primary-foreground hover:bg-primary/90 sm:w-auto"
                            >
                                <Link href={getPricingHref(product)}>Upgrade Plan</Link>
                            </Button>
                        )}
                        {isPaid && !isCrypto && (
                            <ManageSubscriptionButton
                                variant="default"
                                label={isPastDue ? "Update Payment Method" : "Manage Subscription"}
                                className="w-full sm:w-auto"
                            />
                        )}
                        {isPaid && isCrypto && (
                            <Button
                                variant="default"
                                className="w-full rounded-full bg-primary px-6 text-primary-foreground hover:bg-primary/90 sm:w-auto"
                                onClick={() => setShowRenewDialog(true)}
                            >
                                Renew Subscription
                            </Button>
                        )}
                    </div>
                </div>
                <CardContent className="p-8">
                    <div className="grid gap-6 md:grid-cols-3">
                        <div>
                            <p className="mb-1 text-sm font-medium text-muted-foreground">Current Plan</p>
                            <div className="flex items-center gap-2">
                                <span className="text-xl font-medium capitalize">{planId} Plan</span>
                                {isPaid && (
                                    <Badge variant="secondary" className="capitalize">
                                        {status || "active"}
                                    </Badge>
                                )}
                                {isPaid && isCrypto && <Badge variant="outline">Crypto</Badge>}
                            </div>
                        </div>

                        {isPaid && currentPeriodEnd && (
                            <div>
                                <p className="mb-1 text-sm font-medium text-muted-foreground">
                                    {isCrypto || status === "canceled" ? "Expires On" : "Renews On"}
                                </p>
                                <p className="text-xl font-medium">{formatDateStr(currentPeriodEnd)}</p>
                                {showRenewalUrgency && (
                                    <p className="mt-1 text-sm text-warning">
                                        {daysUntilExpiry} {daysUntilExpiry === 1 ? "day" : "days"} remaining
                                    </p>
                                )}
                            </div>
                        )}

                        {!isPaid && (
                            <div>
                                <p className="mb-1 text-sm font-medium text-muted-foreground">Status</p>
                                <p className="text-xl font-medium">Active</p>
                            </div>
                        )}
                    </div>
                    {isPastDue && (
                        <p className="mt-6 text-sm text-warning">
                            Your last payment failed, so paid features are paused. Update your payment method to restore
                            them — starting a new subscription would bill you twice.
                        </p>
                    )}
                </CardContent>
            </Card>
            <PaymentMethodDialog
                open={showRenewDialog}
                onOpenChange={setShowRenewDialog}
                product={product ?? "bundle"}
                tier={planId}
                interval={interval}
                cryptoPlan="renew"
            />
        </>
    )
}
