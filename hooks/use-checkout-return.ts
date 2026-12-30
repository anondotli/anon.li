"use client"

import { useRouter, useSearchParams } from "next/navigation"
import { useEffect, useRef, useState } from "react"
import { toast } from "sonner"

import { analytics } from "@/lib/analytics/events"

/** How often (ms) and how many times to re-read the plan while the payment webhook lands. */
export const CHECKOUT_POLL_INTERVAL_MS = 3000
export const CHECKOUT_MAX_POLLS = 20

type CheckoutReturn = "card" | "crypto" | "canceled" | null

interface CheckoutMessage {
    title: string
    description: string
}

interface CheckoutReturnOptions {
    /** The page the customer returned to, without the query parameters. */
    path: string
    /** Whether the server already reports the paid plan as active. */
    subscribed: boolean
    /** Shown once the plan is active. Must be a stable object, like `delayedMessage`. */
    activeMessage: CheckoutMessage
    /** Shown when the plan is still not active after the last re-read. */
    delayedMessage: CheckoutMessage
}

/**
 * Handles the return from a hosted checkout (`?success=true` for card,
 * `?crypto-success=true`, `?canceled=true`): tracks the completed checkout
 * once and strips the query parameter. The plan is activated by the payment
 * webhook, which can land after the redirect, so the page is re-read until the
 * server reports the plan. Returns whether it is still waiting for that.
 */
export function useCheckoutReturn({ path, subscribed, activeMessage, delayedMessage }: CheckoutReturnOptions): boolean {
    const searchParams = useSearchParams()
    const router = useRouter()
    // Captured once: the URL is cleaned right away, but the pending state must
    // outlive the query param.
    const [checkoutReturn] = useState<CheckoutReturn>(() =>
        searchParams.get("success") === "true"
            ? "card"
            : searchParams.get("crypto-success") === "true"
              ? "crypto"
              : searchParams.get("canceled") === "true"
                ? "canceled"
                : null,
    )
    const [timedOut, setTimedOut] = useState(false)
    const handled = useRef(false)
    const activeMessageShown = useRef(false)
    const paid = checkoutReturn === "card" || checkoutReturn === "crypto"

    useEffect(() => {
        if (handled.current || !checkoutReturn) return
        handled.current = true
        if (checkoutReturn === "canceled") {
            toast.error("Checkout canceled", {
                description: "Your payment was canceled. No charges were made.",
            })
        } else {
            analytics.checkoutCompleted(checkoutReturn)
        }
        router.replace(path)
    }, [checkoutReturn, path, router])

    useEffect(() => {
        if (!paid || !subscribed || activeMessageShown.current) return
        activeMessageShown.current = true
        toast.success(activeMessage.title, { description: activeMessage.description })
    }, [activeMessage, paid, subscribed])

    const pending = paid && !subscribed && !timedOut

    useEffect(() => {
        if (!pending) return
        let polls = 0
        const id = window.setInterval(() => {
            polls += 1
            if (polls > CHECKOUT_MAX_POLLS) {
                window.clearInterval(id)
                setTimedOut(true)
                toast.info(delayedMessage.title, { description: delayedMessage.description })
                return
            }
            router.refresh()
        }, CHECKOUT_POLL_INTERVAL_MS)
        return () => window.clearInterval(id)
    }, [delayedMessage, pending, router])

    return pending
}
