import { NextResponse } from "next/server"

import { isNowPaymentsPaymentStatus } from "@/lib/billing/crypto-payment-status"
import { NOWPaymentsClient } from "@/lib/billing/nowpayments"
import { IN_PROGRESS_RETRY_AFTER_SECONDS, webhookEventLedger } from "@/lib/infra/webhook-events"
import { createLogger } from "@/lib/logger"
import { handleNowPaymentsIpn } from "@/lib/services/billing/crypto-ipn"

const logger = createLogger("NOWPaymentsWebhook")

// NOWPayments re-sends an IPN until acknowledged; each (payment, status)
// transition must take effect once.
const ipnEvents = webhookEventLedger("nowpay:ipn")
const ipnKey = (paymentId: string, status: string) => `${paymentId}:${status}`

export async function POST(req: Request) {
    let body: Record<string, unknown>
    try {
        body = await req.json()
    } catch {
        return new NextResponse("Invalid JSON", { status: 400 })
    }

    // Verify IPN signature
    const signature = req.headers.get("x-nowpayments-sig")
    if (!signature || !NOWPaymentsClient.verifyIPNSignature(body, signature)) {
        logger.error("IPN signature verification failed")
        return new NextResponse("Invalid signature", { status: 400 })
    }

    const paymentId =
        typeof body.payment_id === "string" || typeof body.payment_id === "number" ? String(body.payment_id) : ""
    const paymentStatus = body.payment_status
    const orderId = typeof body.order_id === "string" ? body.order_id : ""

    if (!paymentId || !isNowPaymentsPaymentStatus(paymentStatus) || !orderId) {
        logger.error("Missing required IPN fields", undefined, { paymentId, paymentStatus, orderId })
        return new NextResponse(null, { status: 200 })
    }

    // Atomically claim the IPN — prevents duplicate processing across workers
    const key = ipnKey(paymentId, paymentStatus)
    const claim = await ipnEvents.claim(key)
    if (claim === "done") {
        logger.info("Skipping already processed IPN", { paymentId, paymentStatus })
        return new NextResponse(null, { status: 200 })
    }
    if (claim === "in_progress") {
        return new NextResponse(null, {
            status: 503,
            headers: { "Retry-After": String(IN_PROGRESS_RETRY_AFTER_SECONDS) },
        })
    }

    let outcome: "processed" | "retry"
    try {
        outcome = await handleNowPaymentsIpn({ paymentId, paymentStatus, orderId, body })
    } catch (error) {
        logger.error("IPN handler failed", error, { paymentId, paymentStatus, orderId })
        outcome = "retry"
    }

    if (outcome === "retry") {
        // Release the claim so NOWPayments' retry is processed again.
        await ipnEvents.release(key)
        return new NextResponse(null, { status: 500 })
    }
    await ipnEvents.markProcessed(key)
    return new NextResponse(null, { status: 200 })
}
