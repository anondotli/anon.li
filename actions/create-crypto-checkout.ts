"use server"

import { nanoid } from "nanoid"
import { redirect } from "next/navigation"

import { trackServerEvent } from "@/lib/analytics/posthog.server"
import { runSecureAction } from "@/lib/api/safe-action"
import {
    getCryptoPrice,
    isValidCryptoInterval,
    isValidCryptoProduct,
    isValidCryptoTier,
    type CryptoInterval,
    type CryptoProduct,
    type CryptoTier,
} from "@/lib/billing/crypto-prices"
import { getNOWPaymentsClient } from "@/lib/billing/nowpayments"
import { ValidationError } from "@/lib/errors"
import { publicEnv } from "@/lib/public-env"
import { assertNoLivePersonalSubscription } from "@/lib/services/billing/checkout"
import { createCryptoPayment } from "@/lib/services/billing/crypto-invoice"

interface CryptoCheckoutParams {
    product: CryptoProduct
    tier: CryptoTier
    interval: CryptoInterval
}

export async function createCryptoCheckout(params: CryptoCheckoutParams) {
    const result = await runSecureAction<void, string>({ rateLimitKey: "stripeOps" }, async (_data, userId) => {
        if (
            !isValidCryptoProduct(params.product) ||
            !isValidCryptoTier(params.tier) ||
            !isValidCryptoInterval(params.interval)
        ) {
            throw new ValidationError("Invalid plan selection")
        }

        const price = getCryptoPrice(params.product, params.tier, params.interval)
        if (!price) {
            throw new ValidationError("Invalid plan selection")
        }

        // A running card subscription (or one in dunning) would be billed
        // alongside the crypto period; a running crypto subscription is
        // renewed by paying again.
        await assertNoLivePersonalSubscription(userId, { exceptProvider: "crypto" })

        const orderId = `crypto_${nanoid(21)}`
        const appUrl = publicEnv.NEXT_PUBLIC_APP_URL

        const nowpayments = getNOWPaymentsClient()

        const invoice = await nowpayments.createInvoice({
            priceAmount: price.usdAmount,
            priceCurrency: "usd",
            orderId,
            orderDescription: `anon.li ${price.label}`,
            ipnCallbackUrl: `${appUrl}/api/webhooks/nowpayments`,
            successUrl: `${appUrl}/dashboard/billing/crypto-success?orderId=${orderId}`,
            cancelUrl: `${appUrl}/dashboard/billing?canceled=true`,
        })

        await createCryptoPayment({
            nowPaymentId: orderId,
            invoiceId: String(invoice.id),
            orderId,
            payAmount: 0,
            payCurrency: "pending",
            priceAmount: price.usdAmount,
            priceCurrency: "usd",
            product: params.product,
            tier: params.tier,
            planPriceId: price.stripePriceId,
            status: "waiting",
            userId,
        })

        // Crypto funnel entry (created → paid/expired).
        trackServerEvent(userId, "crypto_invoice_created", {
            product: params.product,
            tier: params.tier,
            interval: params.interval,
            amount: price.usdAmount,
            order_id: orderId,
        })

        return invoice.invoice_url
    })

    if (result.error) {
        return result
    }

    redirect(result.data!)
}
