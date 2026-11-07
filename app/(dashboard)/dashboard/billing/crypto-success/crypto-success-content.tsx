"use client"

import { CheckCircle2, Clock, Loader2, XCircle } from "lucide-react"
import { useRouter } from "next/navigation"
import { useEffect, useState, useMemo } from "react"

import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import {
    isInternalCryptoFailureStatus,
    isInternalCryptoReviewStatus,
    isNowPaymentsPaymentStatus,
    type InternalCryptoFailureStatus,
    type InternalCryptoReviewStatus,
    type NowPaymentsPaymentStatus,
} from "@/lib/billing/crypto-payment-status"

interface CryptoSuccessContentProps {
    orderId: string
}

type PaymentStatus = NowPaymentsPaymentStatus | InternalCryptoFailureStatus | InternalCryptoReviewStatus | "unknown"

const STATUS_STEPS: { key: PaymentStatus[]; label: string }[] = [
    { key: ["waiting", "partially_paid"], label: "Waiting for full payment" },
    { key: ["confirming"], label: "Confirming transaction" },
    { key: ["confirmed", "sending"], label: "Payment confirmed" },
    { key: ["finished"], label: "Subscription active" },
]

function getStepIndex(status: PaymentStatus): number {
    return STATUS_STEPS.findIndex((step) => step.key.includes(status))
}

function isTerminalSuccess(status: PaymentStatus): boolean {
    return status === "finished" || status === "confirmed" || status === "sending"
}

function isTerminalFailure(status: PaymentStatus): boolean {
    return (
        status === "failed" ||
        status === "expired" ||
        status === "refunded" ||
        status === "underpaid" ||
        status === "price_mismatch" ||
        status === "unknown"
    )
}

export function CryptoSuccessContent({ orderId }: CryptoSuccessContentProps) {
    const router = useRouter()
    const [status, setStatus] = useState<PaymentStatus>("waiting")

    const error = isTerminalFailure(status)
    const success = isTerminalSuccess(status)
    const underReview = isInternalCryptoReviewStatus(status)

    // Poll for payment status updates
    useEffect(() => {
        // A held payment is resolved by support, not within this page visit;
        // stop polling and let the billing page reflect the outcome.
        if (isTerminalSuccess(status) || isTerminalFailure(status) || isInternalCryptoReviewStatus(status)) return

        let cancelled = false

        async function fetchStatus() {
            try {
                const res = await fetch(`/api/crypto/status?orderId=${encodeURIComponent(orderId)}`)
                if (!res.ok || cancelled) return
                const data: unknown = await res.json()
                const nextStatus = data && typeof data === "object" && "status" in data ? data.status : null
                if (cancelled) return
                if (
                    isNowPaymentsPaymentStatus(nextStatus) ||
                    isInternalCryptoFailureStatus(nextStatus) ||
                    isInternalCryptoReviewStatus(nextStatus)
                ) {
                    setStatus(nextStatus)
                } else {
                    setStatus("unknown")
                }
            } catch {
                // Silently retry on network error
            }
        }

        void fetchStatus()
        const interval = setInterval(() => void fetchStatus(), 5000)

        return () => {
            cancelled = true
            clearInterval(interval)
        }
    }, [orderId, status])

    // Auto-redirect on success
    useEffect(() => {
        if (!success) return
        const timeout = setTimeout(() => {
            router.push("/dashboard/billing?crypto-success=true")
        }, 3000)
        return () => clearTimeout(timeout)
    }, [success, router])

    const currentStep = useMemo(() => getStepIndex(status), [status])

    if (underReview) {
        return (
            <div className="flex min-h-[60vh] items-center justify-center">
                <Card className="w-full max-w-md rounded-3xl">
                    <CardContent className="space-y-4 p-8 text-center">
                        <Clock className="mx-auto h-12 w-12 text-amber-500" />
                        <h2 className="font-serif text-xl font-medium">Payment Under Review</h2>
                        <p className="text-muted-foreground">
                            We received your payment but need to review it before activating your plan. No action is
                            needed: it will activate automatically once resolved, or support will contact you.
                        </p>
                        <Button onClick={() => router.push("/dashboard/billing")} className="w-full">
                            Back to Billing
                        </Button>
                    </CardContent>
                </Card>
            </div>
        )
    }

    if (error) {
        return (
            <div className="flex min-h-[60vh] items-center justify-center">
                <Card className="w-full max-w-md rounded-3xl">
                    <CardContent className="space-y-4 p-8 text-center">
                        <XCircle className="mx-auto h-12 w-12 text-destructive" />
                        <h2 className="font-serif text-xl font-medium">
                            {status === "refunded"
                                ? "Payment Refunded"
                                : status === "expired"
                                  ? "Payment Expired"
                                  : status === "underpaid"
                                    ? "Payment Underpaid"
                                    : status === "unknown"
                                      ? "Payment Status Unavailable"
                                      : "Payment Failed"}
                        </h2>
                        <p className="text-muted-foreground">
                            {status === "expired"
                                ? "The payment window has expired. Please try again."
                                : status === "refunded"
                                  ? "Your payment has been refunded."
                                  : status === "underpaid"
                                    ? "The amount received was below the required total. Please contact support before trying again."
                                    : status === "price_mismatch"
                                      ? "The invoice details could not be verified. Please contact support before trying again."
                                      : status === "unknown"
                                        ? "We could not verify the latest payment state. Check your billing page or contact support."
                                        : "Something went wrong with your payment. Please try again."}
                        </p>
                        <Button onClick={() => router.push("/dashboard/billing")} className="w-full">
                            Try Again
                        </Button>
                    </CardContent>
                </Card>
            </div>
        )
    }

    return (
        <div className="flex min-h-[60vh] items-center justify-center">
            <Card className="w-full max-w-md rounded-3xl">
                <CardContent className="space-y-6 p-8">
                    <div className="space-y-2 text-center">
                        {success ? (
                            <CheckCircle2 className="mx-auto h-12 w-12 text-green-500" />
                        ) : (
                            <Loader2 className="mx-auto h-12 w-12 animate-spin text-primary" />
                        )}
                        <h2 className="font-serif text-xl font-medium">
                            {success ? "Payment Confirmed!" : "Processing Payment"}
                        </h2>
                        {success && <p className="text-sm text-muted-foreground">Redirecting to billing...</p>}
                    </div>

                    <div className="space-y-3">
                        {STATUS_STEPS.map((step, index) => {
                            const isActive = index === currentStep
                            const isComplete = index < currentStep || success

                            return (
                                <div key={step.label} className="flex items-center gap-3">
                                    <div
                                        className={`flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full text-sm font-medium transition-colors ${
                                            isComplete
                                                ? "bg-green-500 text-white"
                                                : isActive
                                                  ? "bg-primary text-primary-foreground"
                                                  : "bg-muted text-muted-foreground"
                                        }`}
                                    >
                                        {isComplete ? (
                                            <CheckCircle2 className="h-4 w-4" />
                                        ) : isActive ? (
                                            <Clock className="h-4 w-4" />
                                        ) : (
                                            index + 1
                                        )}
                                    </div>
                                    <span
                                        className={`text-sm ${
                                            isComplete || isActive ? "text-foreground" : "text-muted-foreground"
                                        }`}
                                    >
                                        {step.label}
                                    </span>
                                </div>
                            )
                        })}
                    </div>
                </CardContent>
            </Card>
        </div>
    )
}
