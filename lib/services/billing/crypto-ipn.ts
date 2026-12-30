import "server-only"

import { Prisma } from "@prisma/client"

import { trackServerEvent } from "@/lib/analytics/posthog.server"
import { CRYPTO_NEEDS_REVIEW_STATUS, type NowPaymentsPaymentStatus } from "@/lib/billing/crypto-payment-status"
import { isValidCryptoProduct, isValidCryptoTier } from "@/lib/billing/crypto-prices"
import { ENTITLING_SUBSCRIPTION_STATUSES } from "@/lib/billing/subscription-entitlement"
import { getUserBillingState } from "@/lib/data/user"
import { createLogger } from "@/lib/logger"
import { prisma } from "@/lib/prisma"
import { activateCryptoPayment, CRYPTO_TERMINAL_STATUSES } from "@/lib/services/billing/crypto-activation"
import { handleCryptoSubscriptionLoss } from "@/lib/services/billing/crypto-subscription"

/**
 * NOWPayments IPN (instant payment notification) handling: moves a crypto
 * invoice through its statuses, activates the subscription once it is paid in
 * full, and revokes it again on a refund.
 */

const logger = createLogger("NOWPaymentsWebhook")

// Terminal statuses. A refund is the sole higher-precedence transition and may
// supersede another terminal status (most importantly `finished`).
const TERMINAL_STATUSES = new Set<string>(CRYPTO_TERMINAL_STATUSES)

// Statuses that indicate successful payment
const SUCCESS_STATUSES = new Set(["finished", "confirmed", "sending"])

/**
 * Validate that product/tier are recognized crypto plan values.
 * Returns false and logs if invalid.
 */
function validateCryptoProductTier(product: string, tier: string, paymentId: string): boolean {
    if (!isValidCryptoProduct(product) || !isValidCryptoTier(tier)) {
        logger.error("Invalid product/tier in crypto payment", undefined, {
            paymentId,
            product,
            tier,
        })
        return false
    }
    return true
}

export interface NowPaymentsIpn {
    paymentId: string
    paymentStatus: NowPaymentsPaymentStatus
    orderId: string
    /** The verified IPN payload. */
    body: Record<string, unknown>
}

/**
 * Apply one signature-verified IPN. Returns "processed" when the notification
 * has taken effect (or never can), "retry" when NOWPayments should send it
 * again. Throws on transient failures, which also mean "retry".
 */
export async function handleNowPaymentsIpn(ipn: NowPaymentsIpn): Promise<"processed" | "retry"> {
    const { paymentId, paymentStatus, orderId, body } = ipn
    // Look up payment record
    const payment = await prisma.cryptoPayment.findUnique({
        where: { orderId },
    })

    if (!payment) {
        logger.error("CryptoPayment not found for orderId", undefined, { orderId })
        return "processed"
    }

    // This integration creates NOWPayments invoices, so every callback must
    // remain bound to the immutable invoice id returned at checkout. Payment
    // ids may legitimately change for repeated deposits, but the invoice id
    // does not. `order_id` alone is merchant-controlled metadata and is not a
    // sufficient financial ownership check.
    const incomingInvoiceId = body.invoice_id == null ? "" : String(body.invoice_id)
    if (incomingInvoiceId !== payment.invoiceId) {
        logger.error("NOWPayments invoice binding mismatch", undefined, {
            orderId,
            expectedInvoiceId: payment.invoiceId,
            incomingInvoiceId,
        })
        return "processed"
    }

    // A refund is the highest-precedence terminal state: NOWPayments may send
    // it after `finished`, and it must revoke an entitlement that was already
    // granted. Every other event remains unable to overwrite a terminal state,
    // so delayed success notifications cannot restore a refunded purchase.
    // The exception is an invoice we gave up on that was paid after all: its
    // status comes from one payment, and the customer can pay it with another.
    const isRefund = paymentStatus === "refunded"
    const isLatePayment = paymentStatus === "finished" && (payment.status === "expired" || payment.status === "failed")

    // The invoice is paid (and activated, or held for review). Another payment
    // on it must not change its status, or a held one is never activated, and
    // refunding it must not cancel the plan the first payment bought.
    const isPaid =
        payment.periodEnd !== null || ["finished", "refunded", CRYPTO_NEEDS_REVIEW_STATUS].includes(payment.status)
    if (isPaid && paymentId !== payment.nowPaymentId) {
        const details = {
            orderId,
            paymentId,
            paidWithPaymentId: payment.nowPaymentId,
            currentStatus: payment.status,
            newStatus: paymentStatus,
        }
        if (isRefund) {
            logger.error("Refund of a payment that did not buy the plan: subscription not changed", undefined, details)
        } else if (SUCCESS_STATUSES.has(paymentStatus)) {
            // Real money that buys nothing on its own: support decides.
            logger.error("Another payment arrived on a crypto invoice that is already paid", undefined, details)
        } else {
            logger.info("Skipping IPN of another payment on a paid invoice", details)
        }
        return "processed"
    }
    if (TERMINAL_STATUSES.has(payment.status) && !isRefund && !isLatePayment) {
        logger.info("Skipping IPN for terminal status", {
            orderId,
            currentStatus: payment.status,
            newStatus: paymentStatus,
        })
        return "processed"
    }

    const previousStatus = payment.status
    const shouldActivate =
        SUCCESS_STATUSES.has(paymentStatus) &&
        !SUCCESS_STATUSES.has(previousStatus) &&
        // Set by the activation, which happens once per invoice.
        !payment.periodEnd &&
        validateCryptoProductTier(payment.product, payment.tier, payment.id)

    if (isRefund) {
        const refundedAt = new Date()

        // Keep the payment state and its canonical entitlement in the same
        // transaction. updateMany makes this idempotent for legacy/refund
        // replays where the subscription row may already be absent.
        const syntheticSubId = `crypto_${orderId}`
        await prisma.$transaction(
            async (tx) => {
                const entitling = await tx.subscription.count({
                    where: {
                        providerSubscriptionId: syntheticSubId,
                        status: { in: [...ENTITLING_SUBSCRIPTION_STATUSES] },
                    },
                })
                await tx.cryptoPayment.update({
                    where: { id: payment.id },
                    data: {
                        nowPaymentId: paymentId,
                        status: "refunded",
                        payCurrency: String(body.pay_currency ?? payment.payCurrency),
                        payAmount: Number(body.pay_amount ?? payment.payAmount),
                        actuallyPaid: body.actually_paid != null ? Number(body.actually_paid) : payment.actuallyPaid,
                    },
                })
                if (entitling > 0) {
                    // Revoking live access: leave lossNotifiedAt null as the
                    // "loss side effects pending" marker, cleared below.
                    await tx.subscription.updateMany({
                        where: { providerSubscriptionId: syntheticSubId },
                        data: {
                            status: "canceled",
                            currentPeriodEnd: refundedAt,
                            cancelAtPeriodEnd: false,
                        },
                    })
                    // The refunded payment may have replaced an earlier paid
                    // period. If that one has not run out, the customer gets it
                    // back. A row that is `expired` before its end was replaced;
                    // one that ran out has its end in the past. Only the period
                    // right before counts: the remaining time of older ones was
                    // already moved into it.
                    const refunded = await tx.subscription.findUnique({
                        where: { providerSubscriptionId: syntheticSubId },
                        select: { createdAt: true },
                    })
                    const previous = refunded
                        ? await tx.subscription.findFirst({
                              where: {
                                  userId: payment.userId,
                                  organizationId: null,
                                  provider: "crypto",
                                  status: { not: "canceled" },
                                  createdAt: { lt: refunded.createdAt },
                              },
                              orderBy: { createdAt: "desc" },
                              select: { id: true, status: true, currentPeriodEnd: true },
                          })
                        : null
                    if (
                        previous?.status === "expired" &&
                        previous.currentPeriodEnd &&
                        previous.currentPeriodEnd > refundedAt
                    ) {
                        await tx.subscription.updateMany({
                            where: { id: previous.id, status: "expired" },
                            data: { status: "active" },
                        })
                    }
                } else {
                    // Nothing entitling to revoke (already expired/superseded):
                    // no loss to apply. A row already canceled by an earlier
                    // delivery of this refund keeps its pending marker.
                    await tx.subscription.updateMany({
                        where: { providerSubscriptionId: syntheticSubId, status: { not: "canceled" } },
                        data: {
                            status: "canceled",
                            currentPeriodEnd: refundedAt,
                            cancelAtPeriodEnd: false,
                            lossNotifiedAt: refundedAt,
                        },
                    })
                }
            },
            { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
        )

        // A refund that revoked live access is a subscription loss: drop
        // grace, downgrade clock and notification, like a lapsed period.
        // Retryable: on failure the IPN claim is released (500) and the
        // retry finds the pending marker still set.
        const pendingLoss = await prisma.subscription.findFirst({
            where: { providerSubscriptionId: syntheticSubId, status: "canceled", lossNotifiedAt: null },
            select: { id: true },
        })
        if (pendingLoss) {
            const user = await getUserBillingState(payment.userId)
            await handleCryptoSubscriptionLoss(payment.userId, user?.email ?? null)
            await prisma.subscription.updateMany({
                where: { id: pendingLoss.id, lossNotifiedAt: null },
                data: { lossNotifiedAt: new Date() },
            })
        }

        // Revenue instrumentation: a refund revokes the entitlement.
        trackServerEvent(payment.userId, "subscription_canceled", {
            provider: "crypto",
            product: payment.product,
            tier: payment.tier,
            cancel_reason: "refunded",
            order_id: orderId,
        })
    }

    // Validate payment amount before activation
    if (!isRefund && shouldActivate) {
        // The stored invoice amount is the immutable checkout contract.
        // Comparing against today's pricing would incorrectly reject an
        // invoice after a legitimate catalog price change.
        const incomingPriceAmount = Number(body.price_amount)
        const incomingPriceCurrency = String(body.price_currency ?? "").toLowerCase()
        if (
            !Number.isFinite(incomingPriceAmount) ||
            Math.abs(payment.priceAmount - incomingPriceAmount) > 0.5 ||
            incomingPriceCurrency !== payment.priceCurrency.toLowerCase()
        ) {
            logger.error("Crypto IPN invoice amount does not match checkout — blocking activation", undefined, {
                paymentId: payment.id,
                storedAmount: payment.priceAmount,
                incomingAmount: incomingPriceAmount,
                storedCurrency: payment.priceCurrency,
                incomingCurrency: incomingPriceCurrency,
            })
            // Price mismatch is permanent — update status but don't activate
            await prisma.cryptoPayment.updateMany({
                where: {
                    id: payment.id,
                    status: { notIn: [...TERMINAL_STATUSES] },
                },
                data: {
                    nowPaymentId: paymentId,
                    status: "price_mismatch",
                },
            })
            trackServerEvent(payment.userId, "purchase_failed", {
                provider: "crypto",
                product: payment.product,
                tier: payment.tier,
                amount: payment.priceAmount,
                currency: "usd",
                failure_reason: "price_mismatch",
                order_id: orderId,
            })
            return "processed"
        }
        const actuallyPaid = Number(body.actually_paid)
        const payAmount = Number(body.pay_amount)
        if (!Number.isFinite(actuallyPaid) || !Number.isFinite(payAmount) || actuallyPaid <= 0 || payAmount <= 0) {
            logger.error("Crypto success IPN omitted valid payment amounts — blocking activation", undefined, {
                paymentId: payment.id,
                actuallyPaid,
                payAmount,
            })
            // A signed but incomplete provider payload should be retried;
            // entitlement activation always fails closed.
            return "retry"
        }
        if (actuallyPaid < payAmount * 0.95) {
            logger.error("Crypto payment underpaid — blocking activation", undefined, {
                paymentId: payment.id,
                actuallyPaid,
                payAmount,
            })
            // Underpayment is permanent — update status but don't activate
            await prisma.cryptoPayment.updateMany({
                where: {
                    id: payment.id,
                    status: { notIn: [...TERMINAL_STATUSES] },
                },
                data: {
                    nowPaymentId: paymentId,
                    status: "underpaid",
                    actuallyPaid: actuallyPaid,
                    payAmount: payAmount,
                },
            })
            trackServerEvent(payment.userId, "purchase_failed", {
                provider: "crypto",
                product: payment.product,
                tier: payment.tier,
                amount: payment.priceAmount,
                currency: "usd",
                failure_reason: "underpaid",
                order_id: orderId,
            })
            return "processed"
        }
    }

    // Update payment record with IPN data + activate subscription atomically
    // (or hold it for review when a live Stripe subscription conflicts).
    if (!isRefund && shouldActivate) {
        await activateCryptoPayment(payment, {
            status: paymentStatus,
            nowPaymentId: paymentId,
            payCurrency: String(body.pay_currency ?? payment.payCurrency),
            payAmount: Number(body.pay_amount ?? payment.payAmount),
            actuallyPaid: body.actually_paid != null ? Number(body.actually_paid) : payment.actuallyPaid,
        })
    } else if (!isRefund) {
        // Non-activation status update
        // The terminal-state predicate makes this write safe against a refund
        // that commits after the initial lookup but before this update. A held
        // payment was already received in full: a delayed event of it must not
        // end the review, or it is never activated.
        await prisma.cryptoPayment.updateMany({
            where: {
                id: payment.id,
                status: { notIn: [...TERMINAL_STATUSES, CRYPTO_NEEDS_REVIEW_STATUS] },
            },
            data: {
                nowPaymentId: paymentId,
                status: paymentStatus,
                payCurrency: String(body.pay_currency ?? payment.payCurrency),
                payAmount: Number(body.pay_amount ?? payment.payAmount),
                actuallyPaid: body.actually_paid != null ? Number(body.actually_paid) : payment.actuallyPaid,
            },
        })

        // Revenue instrumentation for terminal failure statuses. Intermediate
        // statuses (waiting/confirming) emit nothing.
        if (paymentStatus === "expired") {
            trackServerEvent(payment.userId, "crypto_invoice_expired", {
                product: payment.product,
                tier: payment.tier,
                amount: payment.priceAmount,
                order_id: orderId,
                source: "webhook",
            })
        } else if (paymentStatus === "failed") {
            trackServerEvent(payment.userId, "purchase_failed", {
                provider: "crypto",
                product: payment.product,
                tier: payment.tier,
                amount: payment.priceAmount,
                currency: "usd",
                failure_reason: "failed",
                order_id: orderId,
            })
        }
    }
    return "processed"
}
