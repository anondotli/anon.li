import { describe, it, expect, vi, beforeEach, afterEach, type Mock } from "vitest"

import { POST } from "@/app/api/webhooks/stripe/route"
import { trackServerEvent } from "@/lib/analytics/posthog.server"
import { stripe } from "@/lib/billing/stripe"
import { prisma } from "@/lib/prisma"

// Mock modules BEFORE imports that use them
vi.mock("@/lib/analytics/posthog.server", () => ({
    trackServerEvent: vi.fn(),
}))
vi.mock("next/server", async (importOriginal) => {
    const actual = await importOriginal<typeof import("next/server")>()
    return {
        ...actual,
        after: (fn: () => unknown) => {
            void fn()
        },
    }
})
vi.mock("@/lib/billing/stripe", () => ({
    stripe: {
        webhooks: {
            constructEvent: vi.fn(),
        },
        subscriptions: {
            retrieve: vi.fn(),
        },
        customers: {
            retrieve: vi.fn(),
        },
    },
}))

vi.mock("@/lib/prisma", () => ({
    prisma: {
        user: {
            findUnique: vi.fn(),
            findMany: vi.fn().mockResolvedValue([]),
            update: vi.fn(),
            updateMany: vi.fn().mockResolvedValue({ count: 0 }),
        },
        drop: {
            updateMany: vi.fn(),
        },
        subscription: {
            upsert: vi.fn().mockResolvedValue({}),
            findUnique: vi.fn().mockResolvedValue({
                user: { id: "user_123", email: "test@example.com" },
            }),
            findFirst: vi.fn().mockResolvedValue(null),
            count: vi.fn().mockResolvedValue(0),
            updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        },
        alias: {
            count: vi.fn().mockResolvedValue(0),
            findMany: vi.fn().mockResolvedValue([]),
            updateMany: vi.fn().mockResolvedValue({ count: 0 }),
        },
        domain: {
            count: vi.fn().mockResolvedValue(0),
            findMany: vi.fn().mockResolvedValue([]),
            updateMany: vi.fn().mockResolvedValue({ count: 0 }),
        },
        recipient: {
            count: vi.fn().mockResolvedValue(0),
            findMany: vi.fn().mockResolvedValue([]),
            updateMany: vi.fn().mockResolvedValue({ count: 0 }),
        },
        organization: {
            update: vi.fn().mockResolvedValue({}),
        },
    },
}))

// Store original env
const originalEnv = process.env

// Mock Redis for webhookEventLedger: claim uses SET NX (then GET), markProcessed SET, release DEL
const mockRedisGet = vi.hoisted(() => vi.fn())
const mockRedisSet = vi.fn().mockResolvedValue("OK") // SET NX returns 'OK' on success, null if already exists
const mockRedisDel = vi.hoisted(() => vi.fn().mockResolvedValue(1))

vi.mock("@upstash/redis", () => ({
    Redis: class MockRedis {
        get = mockRedisGet
        set = mockRedisSet
        del = mockRedisDel
    },
}))

// Mock subscription-sync so the test can assert call shape directly while
// keeping the webhook's control flow intact.
const { mockUpsertStripeSubscription, mockMarkSubscriptionCanceledLocally, mockClaimSubscriptionLossNotification } =
    vi.hoisted(() => ({
        mockUpsertStripeSubscription: vi.fn().mockResolvedValue(true),
        mockMarkSubscriptionCanceledLocally: vi.fn().mockResolvedValue(undefined),
        mockClaimSubscriptionLossNotification: vi.fn().mockResolvedValue(true),
    }))
vi.mock("@/lib/services/billing/subscription-sync", () => {
    class InvalidSubscriptionOwnershipError extends Error {
        constructor(message: string) {
            super(message)
            this.name = "InvalidSubscriptionOwnershipError"
        }
    }
    return {
        upsertStripeSubscription: mockUpsertStripeSubscription,
        markSubscriptionCanceledLocally: mockMarkSubscriptionCanceledLocally,
        InvalidSubscriptionOwnershipError,
    }
})
vi.mock("@/lib/services/billing/loss-notification", () => ({
    claimSubscriptionLossNotification: mockClaimSubscriptionLossNotification,
}))

const { mockHandleOrgSubscriptionLoss, mockRestoreOrgDropGrace } = vi.hoisted(() => ({
    mockHandleOrgSubscriptionLoss: vi.fn().mockResolvedValue(undefined),
    mockRestoreOrgDropGrace: vi.fn().mockResolvedValue(0),
}))
vi.mock("@/lib/services/billing/org-billing", () => ({
    handleOrgSubscriptionLoss: mockHandleOrgSubscriptionLoss,
    restoreOrgDropGrace: mockRestoreOrgDropGrace,
}))

const { mockGetOrgAdminEmails } = vi.hoisted(() => ({
    mockGetOrgAdminEmails: vi.fn().mockResolvedValue(["owner@example.com", "admin@example.com"]),
}))
vi.mock("@/lib/data/organization", () => ({
    getOrgAdminEmails: mockGetOrgAdminEmails,
}))

// Create mock functions for resend
const mockSendSubscriptionCanceledEmail = vi.hoisted(() => vi.fn().mockResolvedValue({ success: true }))
const mockSendPaymentActionRequiredEmail = vi.hoisted(() => vi.fn().mockResolvedValue({ success: true }))
const mockSendDowngradeWarningEmail = vi.hoisted(() => vi.fn().mockResolvedValue({ success: true }))
const mockSendCheckoutRecoveryEmail = vi.hoisted(() => vi.fn().mockResolvedValue({ success: true }))

vi.mock("@/lib/email/send", () => ({
    getResendClient: vi.fn(),
    sendWelcomeEmail: vi.fn().mockResolvedValue({ success: true }),
    sendSubscriptionCanceledEmail: mockSendSubscriptionCanceledEmail,
    sendPaymentActionRequiredEmail: mockSendPaymentActionRequiredEmail,
    sendFileExpiringEmail: vi.fn().mockResolvedValue({ success: true }),
    sendDropExpiringEmail: vi.fn().mockResolvedValue({ success: true }),
    sendDownloadLimitReachedEmail: vi.fn().mockResolvedValue({ success: true }),
    sendDomainDeletedEmail: vi.fn().mockResolvedValue({ success: true }),
    sendDomainUnverifiedEmail: vi.fn().mockResolvedValue({ success: true }),
    sendMagicLinkEmail: vi.fn().mockResolvedValue({ success: true }),
    sendEmail: vi.fn().mockResolvedValue({ success: true }),
    sendRecipientVerificationEmail: vi.fn().mockResolvedValue({ success: true }),
    sendDowngradeWarningEmail: mockSendDowngradeWarningEmail,
    sendResourcesScheduledForRemovalEmail: vi.fn().mockResolvedValue({ success: true }),
    sendResourcesDeletedEmail: vi.fn().mockResolvedValue({ success: true }),
    sendCryptoPaymentConfirmationEmail: vi.fn().mockResolvedValue({ success: true }),
    sendCryptoRenewalReminderEmail: vi.fn().mockResolvedValue({ success: true }),
    sendCheckoutRecoveryEmail: mockSendCheckoutRecoveryEmail,
}))

// Mock BillingDowngradeService to isolate webhook tests
const mockRecordDowngrade = vi.hoisted(() => vi.fn().mockResolvedValue(undefined))
const mockCancelDowngrade = vi.hoisted(() => vi.fn().mockResolvedValue(undefined))
const mockHandlePersonalSubscriptionLoss = vi.hoisted(() => vi.fn().mockResolvedValue(new Date()))
const mockCalculateExcess = vi.hoisted(() =>
    vi.fn().mockResolvedValue({
        excessRandom: 0,
        excessCustom: 0,
        excessDomains: 0,
        excessRecipients: 0,
    }),
)

vi.mock("@/lib/services/billing/downgrade", () => ({
    BillingDowngradeService: {
        recordDowngrade: mockRecordDowngrade,
        cancelDowngrade: mockCancelDowngrade,
        calculateExcess: mockCalculateExcess,
        handlePersonalSubscriptionLoss: mockHandlePersonalSubscriptionLoss,
    },
}))

vi.mock("next/headers", () => ({
    headers: vi.fn().mockResolvedValue({
        get: vi.fn().mockReturnValue("test-signature"),
    }),
}))

// Type-safe mock references
const mockConstructEvent = stripe.webhooks.constructEvent as Mock
const mockSubscriptionsRetrieve = stripe.subscriptions.retrieve as Mock
const mockCustomersRetrieve = stripe.customers.retrieve as Mock
const mockUserFindUnique = prisma.user.findUnique as Mock
const mockUserUpdate = prisma.user.update as Mock
const mockDropUpdateMany = prisma.drop.updateMany as Mock
const mockSubscriptionFindUnique = prisma.subscription.findUnique as Mock
const mockSubscriptionCount = prisma.subscription.count as Mock
const mockTrackServerEvent = trackServerEvent as Mock

// beforeEach maps this synthetic price ID to Bundle Plus monthly, so
// getPlanFromPriceId resolves subscription and abandoned-checkout fixtures.
const BUNDLE_PLUS_MONTHLY_PRICE_ID = "price_123"

describe("Stripe Webhook Handler", () => {
    beforeEach(() => {
        vi.clearAllMocks()
        // Reset Redis mock — SET NX returns 'OK' (claim succeeded)
        mockRedisSet.mockReset()
        mockRedisSet.mockResolvedValue("OK")
        mockRedisDel.mockReset()
        mockRedisDel.mockResolvedValue(1)
        mockClaimSubscriptionLossNotification.mockResolvedValue(true)
        mockSubscriptionFindUnique.mockResolvedValue({
            status: "active",
            userId: "user_123",
            organizationId: null,
            user: { id: "user_123", email: "test@example.com" },
        })
        process.env = {
            ...originalEnv,
            STRIPE_SECRET_KEY: "sk_test_123",
            STRIPE_WEBHOOK_SECRET: "whsec_test_123",
            UPSTASH_REDIS_REST_URL: "https://test.upstash.io",
            UPSTASH_REDIS_REST_TOKEN: "test_token",
            STRIPE_BUNDLE_PLUS_MONTHLY_PRICE_ID: BUNDLE_PLUS_MONTHLY_PRICE_ID,
        }
    })

    afterEach(() => {
        process.env = originalEnv
    })

    describe("Signature Verification", () => {
        it("should return 400 for invalid signature", async () => {
            mockConstructEvent.mockImplementation(() => {
                throw new Error("Invalid signature")
            })

            const request = new Request("http://localhost/api/webhooks/stripe", {
                method: "POST",
                body: JSON.stringify({}),
            })

            const response = await POST(request)
            expect(response.status).toBe(400)
        })

        it("should not leak error details in response body", async () => {
            mockConstructEvent.mockImplementation(() => {
                throw new Error("Detailed internal error: key xyz expired")
            })

            const request = new Request("http://localhost/api/webhooks/stripe", {
                method: "POST",
                body: JSON.stringify({}),
            })

            const response = await POST(request)
            const body = await response.text()
            expect(body).toBe("Webhook signature verification failed")
            expect(body).not.toContain("Detailed internal error")
        })
    })

    describe("Idempotency", () => {
        it("should skip already processed events", async () => {
            // SET NX returns null when the key already exists
            mockRedisSet.mockResolvedValueOnce(null)
            mockRedisGet.mockResolvedValueOnce("done")

            mockConstructEvent.mockReturnValue({
                id: "evt_duplicate",
                type: "checkout.session.completed",
                data: { object: {} },
            } as never)

            const request = new Request("http://localhost/api/webhooks/stripe", {
                method: "POST",
                body: JSON.stringify({}),
            })

            const response = await POST(request)
            expect(response.status).toBe(200)
            // Verify no handler was invoked (no subscription retrieve, no user update)
            expect(mockSubscriptionsRetrieve).not.toHaveBeenCalled()
            expect(mockUserUpdate).not.toHaveBeenCalled()
        })

        it("asks Stripe to retry an event that another delivery is still handling", async () => {
            mockRedisSet.mockResolvedValueOnce(null)
            mockRedisGet.mockResolvedValueOnce("processing")
            mockConstructEvent.mockReturnValue({
                id: "evt_in_progress",
                type: "checkout.session.completed",
                data: { object: {} },
            } as never)

            const response = await POST(
                new Request("http://localhost/api/webhooks/stripe", { method: "POST", body: JSON.stringify({}) }),
            )

            expect(response.status).toBe(503)
            expect(Number(response.headers.get("Retry-After"))).toBeGreaterThan(0)
            expect(mockSubscriptionsRetrieve).not.toHaveBeenCalled()
            // The claim belongs to the other delivery.
            expect(mockRedisDel).not.toHaveBeenCalled()
        })
    })

    describe("Error Handling", () => {
        it("should return 500 on transient errors so Stripe retries", async () => {
            mockConstructEvent.mockReturnValue({
                id: "evt_handler_error",
                type: "invoice.payment_succeeded",
                data: {
                    object: {
                        id: "in_123",
                        parent: {
                            type: "subscription_details",
                            subscription_details: { subscription: "sub_123" },
                        },
                    },
                },
            } as never)

            // Force handler to throw a transient error
            mockSubscriptionsRetrieve.mockRejectedValue(new Error("Stripe API down"))

            const request = new Request("http://localhost/api/webhooks/stripe", {
                method: "POST",
                body: JSON.stringify({}),
            })

            const response = await POST(request)
            expect(response.status).toBe(500)
        })

        it("releases an unknown-price event so it succeeds after configuration is restored", async () => {
            mockConstructEvent.mockReturnValue({
                id: "evt_unknown_price",
                type: "checkout.session.completed",
                data: {
                    object: {
                        id: "cs_unknown_price",
                        metadata: { userId: "user_123" },
                        customer: "cus_123",
                        subscription: "sub_unknown_price",
                    },
                },
            } as never)
            mockSubscriptionsRetrieve.mockResolvedValue({
                id: "sub_unknown_price",
                status: "active",
                customer: "cus_123",
                items: { data: [{ price: { id: "price_not_configured" } }] },
            } as never)
            mockUpsertStripeSubscription.mockResolvedValueOnce(false).mockResolvedValueOnce(true)

            const makeRequest = () =>
                new Request("http://localhost/api/webhooks/stripe", {
                    method: "POST",
                    body: JSON.stringify({}),
                })

            const firstResponse = await POST(makeRequest())
            expect(firstResponse.status).toBe(500)
            expect(mockRedisDel).toHaveBeenCalledWith("stripe:event:evt_unknown_price")
            expect(mockCancelDowngrade).not.toHaveBeenCalled()

            const retryResponse = await POST(makeRequest())
            expect(retryResponse.status).toBe(200)
            expect(mockUpsertStripeSubscription).toHaveBeenCalledTimes(2)
            expect(mockCancelDowngrade).toHaveBeenCalledWith("user_123")
        })

        it("retries when a subscription event arrives before its canonical row exists", async () => {
            const subscription = {
                id: "sub_not_linked_yet",
                status: "active",
                items: { data: [{ price: { id: "price_123" } }] },
            }
            mockConstructEvent.mockReturnValue({
                id: "evt_not_linked_yet",
                type: "customer.subscription.updated",
                data: { object: subscription },
            } as never)
            mockSubscriptionFindUnique.mockResolvedValueOnce(null)
            mockSubscriptionsRetrieve.mockResolvedValue(subscription as never)

            const response = await POST(
                new Request("http://localhost/api/webhooks/stripe", {
                    method: "POST",
                    body: JSON.stringify({}),
                }),
            )

            expect(response.status).toBe(500)
            expect(mockRedisDel).toHaveBeenCalledWith("stripe:event:evt_not_linked_yet")
            expect(mockUpsertStripeSubscription).not.toHaveBeenCalled()
        })
    })

    describe("Event Handling", () => {
        it("should handle checkout.session.completed", async () => {
            const mockSession = {
                id: "cs_123",
                metadata: { userId: "user_123" },
                customer: "cus_123",
                subscription: "sub_123",
            }

            const mockSubscription = {
                id: "sub_123",
                customer: "cus_123",
                current_period_end: Math.floor(Date.now() / 1000) + 86400 * 30,
                cancel_at_period_end: false,
                items: {
                    data: [{ price: { id: "price_123" } }],
                },
            }

            mockConstructEvent.mockReturnValue({
                id: "evt_123",
                type: "checkout.session.completed",
                data: { object: mockSession },
            } as never)

            mockSubscriptionsRetrieve.mockResolvedValue(mockSubscription as never)
            mockUserUpdate.mockResolvedValue({} as never)

            const request = new Request("http://localhost/api/webhooks/stripe", {
                method: "POST",
                body: JSON.stringify({}),
            })

            const response = await POST(request)
            expect(response.status).toBe(200)
        })

        it("should handle customer.subscription.updated and track cancellation", async () => {
            const mockSubscription = {
                id: "sub_123",
                status: "active",
                current_period_end: Math.floor(Date.now() / 1000) + 86400 * 30,
                cancel_at_period_end: true, // User scheduled cancellation
                items: {
                    data: [{ price: { id: "price_123" } }],
                },
            }

            mockConstructEvent.mockReturnValue({
                id: "evt_unique_update", // Unique ID to avoid Redis collision
                type: "customer.subscription.updated",
                data: { object: mockSubscription },
            } as never)
            mockSubscriptionsRetrieve.mockResolvedValue(mockSubscription as never)

            mockUserUpdate.mockResolvedValue({} as never)

            const request = new Request("http://localhost/api/webhooks/stripe", {
                method: "POST",
                body: JSON.stringify({}),
            })

            const response = await POST(request)
            expect(response.status).toBe(200)

            // Verify that cancelAtPeriodEnd is tracked on the canonical Subscription row
            expect(mockUpsertStripeSubscription).toHaveBeenCalledWith(
                "user_123",
                expect.objectContaining({
                    id: "sub_123",
                    cancel_at_period_end: true,
                }),
            )
        })

        it("should handle customer.subscription.deleted", async () => {
            const mockSubscription = {
                id: "sub_123",
                status: "canceled",
                customer: "cus_123",
                current_period_end: Math.floor(Date.now() / 1000),
                cancel_at_period_end: false,
                items: {
                    data: [
                        {
                            price: { id: "price_123" },
                            current_period_start: Math.floor(Date.now() / 1000) - 86400 * 30,
                            current_period_end: Math.floor(Date.now() / 1000),
                        },
                    ],
                },
            }

            mockConstructEvent.mockReturnValue({
                id: "evt_789",
                type: "customer.subscription.deleted",
                data: { object: mockSubscription },
            } as never)

            mockUserFindUnique.mockResolvedValue({
                id: "user_123",
                email: "test@example.com",
            } as never)
            mockUserUpdate.mockResolvedValue({} as never)
            mockDropUpdateMany.mockResolvedValue({ count: 0 })

            const request = new Request("http://localhost/api/webhooks/stripe", {
                method: "POST",
                body: JSON.stringify({}),
            })

            const response = await POST(request)
            expect(response.status).toBe(200)
        })

        describe("organization subscription with a deleted buyer", () => {
            const canonicalOrgOwner = {
                userId: null,
                organizationId: "org_123",
                user: null,
            }

            function makeOrgSubscription(status: string) {
                return {
                    id: "sub_orphaned_org",
                    status,
                    customer: "cus_org_123",
                    metadata: {}, // canonical org link must survive missing Stripe metadata
                    current_period_end: Math.floor(Date.now() / 1000) + 86400 * 30,
                    cancel_at_period_end: false,
                    items: {
                        data: [
                            {
                                price: { id: "price_123" },
                                quantity: 7,
                            },
                        ],
                    },
                }
            }

            async function postEvent(type: string, object: unknown, id: string) {
                mockConstructEvent.mockReturnValue({
                    id,
                    type,
                    data: { object },
                } as never)

                return POST(
                    new Request("http://localhost/api/webhooks/stripe", {
                        method: "POST",
                        body: JSON.stringify({}),
                    }),
                )
            }

            it("syncs status and seats on customer.subscription.updated", async () => {
                const subscription = makeOrgSubscription("active")
                mockSubscriptionFindUnique.mockResolvedValue(canonicalOrgOwner)
                mockSubscriptionsRetrieve.mockResolvedValue(subscription as never)

                const response = await postEvent(
                    "customer.subscription.updated",
                    subscription,
                    "evt_orphaned_org_updated",
                )

                expect(response.status).toBe(200)
                expect(mockUpsertStripeSubscription).toHaveBeenCalledWith(
                    null,
                    expect.objectContaining({
                        id: "sub_orphaned_org",
                        status: "active",
                        items: { data: [expect.objectContaining({ quantity: 7 })] },
                    }),
                )
                expect(mockHandleOrgSubscriptionLoss).not.toHaveBeenCalled()
                // An active org subscription undoes any earlier drop grace.
                expect(mockRestoreOrgDropGrace).toHaveBeenCalledWith("org_123")
            })

            it("syncs a dunning payment failure without starting the org loss flow", async () => {
                const subscription = makeOrgSubscription("past_due")
                mockSubscriptionFindUnique.mockResolvedValue(canonicalOrgOwner)
                mockSubscriptionsRetrieve.mockResolvedValue(subscription as never)

                const response = await postEvent(
                    "invoice.payment_failed",
                    {
                        id: "in_orphaned_org",
                        parent: { subscription_details: { subscription: subscription.id } },
                    },
                    "evt_orphaned_org_payment_failed",
                )

                expect(response.status).toBe(200)
                expect(mockUpsertStripeSubscription).toHaveBeenCalledWith(null, subscription)
                // Stripe is still retrying: files are not put on an expiry clock.
                expect(mockHandleOrgSubscriptionLoss).not.toHaveBeenCalled()
                expect(mockRecordDowngrade).not.toHaveBeenCalled()
                expect(mockSendSubscriptionCanceledEmail).not.toHaveBeenCalled()
            })

            it("applies the org downgrade flow once dunning gives up (unpaid)", async () => {
                const subscription = makeOrgSubscription("unpaid")
                mockSubscriptionFindUnique.mockResolvedValue(canonicalOrgOwner)
                mockSubscriptionsRetrieve.mockResolvedValue(subscription as never)

                const response = await postEvent(
                    "invoice.payment_failed",
                    {
                        id: "in_orphaned_org_unpaid",
                        parent: { subscription_details: { subscription: subscription.id } },
                    },
                    "evt_orphaned_org_payment_failed_unpaid",
                )

                expect(response.status).toBe(200)
                expect(mockClaimSubscriptionLossNotification).toHaveBeenCalledWith("sub_orphaned_org")
                expect(mockHandleOrgSubscriptionLoss).toHaveBeenCalledWith("org_123", expect.any(Date), {
                    notify: true,
                })
                expect(mockRecordDowngrade).not.toHaveBeenCalled()
            })

            it("does not re-notify org admins on a repeated loss signal", async () => {
                const subscription = makeOrgSubscription("unpaid")
                mockSubscriptionFindUnique.mockResolvedValue(canonicalOrgOwner)
                mockSubscriptionsRetrieve.mockResolvedValue(subscription as never)
                mockClaimSubscriptionLossNotification.mockResolvedValueOnce(false)

                const response = await postEvent(
                    "customer.subscription.updated",
                    subscription,
                    "evt_orphaned_org_updated_unpaid",
                )

                expect(response.status).toBe(200)
                expect(mockHandleOrgSubscriptionLoss).toHaveBeenCalledWith("org_123", expect.any(Date), {
                    notify: false,
                })
            })

            it("syncs deletion and applies the org downgrade flow", async () => {
                const subscription = makeOrgSubscription("canceled")
                mockSubscriptionFindUnique.mockResolvedValue(canonicalOrgOwner)

                const response = await postEvent(
                    "customer.subscription.deleted",
                    subscription,
                    "evt_orphaned_org_deleted",
                )

                expect(response.status).toBe(200)
                expect(mockUpsertStripeSubscription).toHaveBeenCalledWith(null, subscription)
                expect(mockHandleOrgSubscriptionLoss).toHaveBeenCalledWith("org_123", expect.any(Date), {
                    notify: true,
                })
                expect(mockHandlePersonalSubscriptionLoss).not.toHaveBeenCalled()
            })

            it("syncs a resumed org subscription without requiring a personal actor", async () => {
                const subscription = makeOrgSubscription("active")
                mockSubscriptionFindUnique.mockResolvedValue(canonicalOrgOwner)

                const response = await postEvent(
                    "customer.subscription.resumed",
                    subscription,
                    "evt_orphaned_org_resumed",
                )

                expect(response.status).toBe(200)
                expect(mockUpsertStripeSubscription).toHaveBeenCalledWith(null, subscription)
                expect(mockCancelDowngrade).not.toHaveBeenCalled()
                expect(mockRestoreOrgDropGrace).toHaveBeenCalledWith("org_123")
            })

            it("notifies current org admins when payment action is required", async () => {
                mockSubscriptionFindUnique.mockResolvedValue(canonicalOrgOwner)

                const response = await postEvent(
                    "invoice.payment_action_required",
                    {
                        id: "in_orphaned_org_action",
                        subscription: "sub_orphaned_org",
                        hosted_invoice_url: "https://stripe.example/invoice",
                    },
                    "evt_orphaned_org_action_required",
                )

                expect(response.status).toBe(200)
                expect(mockGetOrgAdminEmails).toHaveBeenCalledWith("org_123")
                expect(mockSendPaymentActionRequiredEmail).toHaveBeenCalledTimes(2)
                expect(mockSendPaymentActionRequiredEmail).toHaveBeenCalledWith(
                    "owner@example.com",
                    "https://stripe.example/invoice",
                )
                expect(mockSendPaymentActionRequiredEmail).toHaveBeenCalledWith(
                    "admin@example.com",
                    "https://stripe.example/invoice",
                )
            })
        })
    })

    describe("customer.subscription.deleted robustness", () => {
        function postDeleted(id: string, subscription: Record<string, unknown>) {
            mockConstructEvent.mockReturnValue({
                id,
                type: "customer.subscription.deleted",
                data: { object: subscription },
            } as never)

            return POST(
                new Request("http://localhost/api/webhooks/stripe", {
                    method: "POST",
                    body: JSON.stringify({}),
                }),
            )
        }

        const baseSubscription = {
            status: "canceled",
            customer: "cus_legacy",
            cancellation_details: { reason: "cancellation_requested" },
            items: { data: [{ price: { id: "price_legacy_unknown" } }] },
        }

        it("acknowledges permanently when there is no local row and no resolvable owner", async () => {
            mockSubscriptionFindUnique.mockResolvedValueOnce(null)
            mockCustomersRetrieve.mockResolvedValueOnce({ id: "cus_legacy", deleted: true, email: null })

            const response = await postDeleted("evt_deleted_unresolvable", { ...baseSubscription, id: "sub_legacy_1" })

            expect(response.status).toBe(200)
            // Marked done (no Stripe retry) and nothing revoked.
            expect(mockRedisSet).toHaveBeenCalledWith("stripe:event:evt_deleted_unresolvable", "done", {
                ex: 86400 * 7,
            })
            expect(mockRedisDel).not.toHaveBeenCalled()
            expect(mockUpsertStripeSubscription).not.toHaveBeenCalled()
            expect(mockHandlePersonalSubscriptionLoss).not.toHaveBeenCalled()
        })

        it("retries when the Stripe customer lookup fails transiently", async () => {
            mockSubscriptionFindUnique.mockResolvedValueOnce(null)
            mockCustomersRetrieve.mockRejectedValueOnce(new Error("Stripe API down"))

            const response = await postDeleted("evt_deleted_transient", { ...baseSubscription, id: "sub_legacy_2" })

            expect(response.status).toBe(500)
            expect(mockRedisDel).toHaveBeenCalledWith("stripe:event:evt_deleted_transient")
            expect(mockHandlePersonalSubscriptionLoss).not.toHaveBeenCalled()
        })

        it("resolves an unlinked owner by customer email and applies the downgrade flow", async () => {
            mockSubscriptionFindUnique.mockResolvedValueOnce(null)
            mockCustomersRetrieve.mockResolvedValueOnce({
                id: "cus_legacy",
                deleted: false,
                email: "legacy@example.com",
            })
            mockUserFindUnique.mockResolvedValue({ id: "user_legacy", email: "legacy@example.com" })
            mockSubscriptionCount.mockResolvedValueOnce(0)

            const response = await postDeleted("evt_deleted_email_resolved", {
                ...baseSubscription,
                id: "sub_legacy_3",
            })

            expect(response.status).toBe(200)
            expect(mockUpsertStripeSubscription).not.toHaveBeenCalled()
            // No canonical row to record a claim on: always notify.
            expect(mockClaimSubscriptionLossNotification).not.toHaveBeenCalled()
            expect(mockHandlePersonalSubscriptionLoss).toHaveBeenCalledWith("user_legacy", "legacy@example.com", {
                notify: true,
            })
        })

        it("skips personal downgrade side effects when the user retains another active subscription", async () => {
            mockSubscriptionFindUnique.mockResolvedValueOnce(null)
            mockCustomersRetrieve.mockResolvedValueOnce({
                id: "cus_legacy",
                deleted: false,
                email: "legacy@example.com",
            })
            mockUserFindUnique.mockResolvedValue({ id: "user_legacy", email: "legacy@example.com" })
            mockSubscriptionCount.mockResolvedValueOnce(1)

            const response = await postDeleted("evt_deleted_retained", { ...baseSubscription, id: "sub_legacy_4" })

            expect(response.status).toBe(200)
            expect(mockHandlePersonalSubscriptionLoss).not.toHaveBeenCalled()
        })

        it("cancels the canonical row when the price is no longer configured", async () => {
            mockUpsertStripeSubscription.mockResolvedValueOnce(false)
            mockSubscriptionCount.mockResolvedValueOnce(0)

            const response = await postDeleted("evt_deleted_unknown_price", { ...baseSubscription, id: "sub_123" })

            expect(response.status).toBe(200)
            expect(mockMarkSubscriptionCanceledLocally).toHaveBeenCalledWith("sub_123")
            expect(mockHandlePersonalSubscriptionLoss).toHaveBeenCalledWith("user_123", "test@example.com", {
                notify: true,
            })
        })

        it("cancels the canonical row when the ownership is invalid", async () => {
            const { InvalidSubscriptionOwnershipError } = await import("@/lib/services/billing/subscription-sync")
            mockUpsertStripeSubscription.mockRejectedValueOnce(
                new InvalidSubscriptionOwnershipError("business subscriptions require organization ownership"),
            )
            mockSubscriptionCount.mockResolvedValueOnce(0)

            const response = await postDeleted("evt_deleted_bad_ownership", { ...baseSubscription, id: "sub_123" })

            expect(response.status).toBe(200)
            expect(mockMarkSubscriptionCanceledLocally).toHaveBeenCalledWith("sub_123")
            expect(mockHandlePersonalSubscriptionLoss).toHaveBeenCalledWith("user_123", "test@example.com", {
                notify: true,
            })
        })
    })

    describe("checkout.session.expired (abandoned-checkout recovery)", () => {
        function postExpired(id: string, session: Record<string, unknown>) {
            mockConstructEvent.mockReturnValue({
                id,
                type: "checkout.session.expired",
                data: { object: session },
            } as never)

            return POST(
                new Request("http://localhost/api/webhooks/stripe", {
                    method: "POST",
                    body: JSON.stringify({}),
                }),
            )
        }

        const baseSession = {
            id: "cs_abandoned_1",
            status: "expired",
            metadata: { userId: "user_123" },
            client_reference_id: "user_123",
            line_items: {
                data: [
                    {
                        price: {
                            id: BUNDLE_PLUS_MONTHLY_PRICE_ID,
                            recurring: { interval: "month" },
                        },
                    },
                ],
            },
        }

        it("sends a recovery email and tracks checkout_expired when a checkout expires unpaid", async () => {
            mockUserFindUnique.mockResolvedValue({ email: "test@example.com" })

            const response = await postExpired("evt_expired_1", { ...baseSession })

            expect(response.status).toBe(200)
            expect(mockSendCheckoutRecoveryEmail).toHaveBeenCalledWith(
                "test@example.com",
                "user_123",
                { product: "bundle", tier: "plus" },
                "checkout-recovery/cs_abandoned_1",
            )
            expect(mockTrackServerEvent).toHaveBeenCalledWith(
                "user_123",
                "checkout_expired",
                expect.objectContaining({
                    provider: "stripe",
                    product: "bundle",
                    tier: "plus",
                    frequency: "month",
                    is_org_checkout: false,
                    session_id: "cs_abandoned_1",
                }),
            )
            // Throttle claimed for the configured window.
            expect(mockRedisSet).toHaveBeenCalledWith("checkout:recovery:user_123", "sent", { nx: true, ex: 7 * 86400 })
        })

        it("tracks checkout_expired but skips the email when the user already subscribed", async () => {
            mockUserFindUnique.mockResolvedValue({ email: "test@example.com" })
            mockSubscriptionCount.mockResolvedValueOnce(1)

            const response = await postExpired("evt_expired_converted", { ...baseSession, id: "cs_abandoned_2" })

            expect(response.status).toBe(200)
            expect(mockTrackServerEvent).toHaveBeenCalledWith(
                "user_123",
                "checkout_expired",
                expect.objectContaining({ product: "bundle" }),
            )
            expect(mockSendCheckoutRecoveryEmail).not.toHaveBeenCalled()
        })

        it("skips the email when a recovery email was sent within the throttle window", async () => {
            mockUserFindUnique.mockResolvedValue({ email: "test@example.com" })
            // Event claim succeeds, throttle SET NX finds an existing key.
            mockRedisSet.mockResolvedValueOnce("OK").mockResolvedValueOnce(null)

            const response = await postExpired("evt_expired_throttled", { ...baseSession, id: "cs_abandoned_3" })

            expect(response.status).toBe(200)
            expect(mockSendCheckoutRecoveryEmail).not.toHaveBeenCalled()
            expect(mockTrackServerEvent).toHaveBeenCalledWith("user_123", "checkout_expired", expect.anything())
        })

        it.each([
            ["drip-unsubscribed", { dripUnsubscribed: true }],
            ["banned", { banned: true }],
        ])("skips the email for %s users without claiming the throttle", async (_label, flags) => {
            mockUserFindUnique.mockResolvedValue({ email: "test@example.com", ...flags })

            const response = await postExpired("evt_expired_optout", { ...baseSession, id: "cs_abandoned_optout" })

            expect(response.status).toBe(200)
            expect(mockSendCheckoutRecoveryEmail).not.toHaveBeenCalled()
            expect(mockRedisSet).not.toHaveBeenCalledWith(
                "checkout:recovery:user_123",
                expect.anything(),
                expect.anything(),
            )
        })

        it("acknowledges permanently when no owner is resolvable", async () => {
            const response = await postExpired("evt_expired_orphan", {
                id: "cs_abandoned_orphan",
                status: "expired",
            })

            expect(response.status).toBe(200)
            expect(mockRedisSet).toHaveBeenCalledWith("stripe:event:evt_expired_orphan", "done", { ex: 86400 * 7 })
            expect(mockRedisDel).not.toHaveBeenCalled()
            expect(mockSendCheckoutRecoveryEmail).not.toHaveBeenCalled()
            expect(mockTrackServerEvent).not.toHaveBeenCalled()
        })

        it("resolves the owner by checkout email when metadata is missing", async () => {
            // First lookup: getUserIdByEmail → { id }; second: email for sending.
            mockUserFindUnique
                .mockResolvedValueOnce({ id: "user_by_email" })
                .mockResolvedValueOnce({ email: "fallback@example.com" })

            const response = await postExpired("evt_expired_fallback", {
                ...baseSession,
                id: "cs_abandoned_fallback",
                metadata: {},
                client_reference_id: null,
                customer_email: "fallback@example.com",
            })

            expect(response.status).toBe(200)
            expect(mockSendCheckoutRecoveryEmail).toHaveBeenCalledWith(
                "fallback@example.com",
                "user_by_email",
                { product: "bundle", tier: "plus" },
                "checkout-recovery/cs_abandoned_fallback",
            )
        })

        it("releases the throttle when the email send fails so a later expiry can retry", async () => {
            mockUserFindUnique.mockResolvedValue({ email: "test@example.com" })
            mockSendCheckoutRecoveryEmail.mockResolvedValueOnce({ success: false })

            const response = await postExpired("evt_expired_send_failed", { ...baseSession, id: "cs_abandoned_5" })

            expect(response.status).toBe(200)
            expect(mockRedisDel).toHaveBeenCalledWith("checkout:recovery:user_123")
        })

        it("checks the org subscriptions for an expired team checkout", async () => {
            mockUserFindUnique.mockResolvedValue({ email: "test@example.com" })
            mockSubscriptionCount.mockResolvedValueOnce(1)

            const response = await postExpired("evt_expired_org_converted", {
                ...baseSession,
                id: "cs_abandoned_org",
                metadata: { userId: "user_123", organizationId: "org_123" },
            })

            expect(response.status).toBe(200)
            expect(mockSubscriptionCount).toHaveBeenCalledWith({
                where: { organizationId: "org_123", status: { in: ["active", "trialing"] } },
            })
            expect(mockSendCheckoutRecoveryEmail).not.toHaveBeenCalled()
            expect(mockTrackServerEvent).toHaveBeenCalledWith(
                "user_123",
                "checkout_expired",
                expect.objectContaining({ is_org_checkout: true }),
            )
        })
    })

    describe("billing loss and recovery", () => {
        function post(id: string, type: string, object: unknown) {
            mockConstructEvent.mockReturnValue({ id, type, data: { object } } as never)
            return POST(
                new Request("http://localhost/api/webhooks/stripe", {
                    method: "POST",
                    body: JSON.stringify({}),
                }),
            )
        }

        function personalSubscription(status: string) {
            return {
                id: "sub_123",
                status,
                customer: "cus_123",
                cancel_at_period_end: false,
                items: { data: [{ price: { id: "price_123" } }] },
            }
        }

        it("resolves the invoice subscription from parent.subscription_details (expanded object)", async () => {
            const subscription = personalSubscription("active")
            mockSubscriptionsRetrieve.mockResolvedValue(subscription as never)

            const response = await post("evt_paid_parent_object", "invoice.payment_succeeded", {
                id: "in_parent_object",
                parent: {
                    type: "subscription_details",
                    subscription_details: { subscription: { id: "sub_123" } },
                },
            })

            expect(response.status).toBe(200)
            expect(mockSubscriptionsRetrieve).toHaveBeenCalledWith("sub_123")
            expect(mockCancelDowngrade).toHaveBeenCalledWith("user_123")
        })

        it("still resolves a legacy top-level invoice.subscription", async () => {
            const subscription = personalSubscription("active")
            mockSubscriptionsRetrieve.mockResolvedValue(subscription as never)

            const response = await post("evt_paid_legacy", "invoice.payment_succeeded", {
                id: "in_legacy",
                subscription: "sub_123",
            })

            expect(response.status).toBe(200)
            expect(mockSubscriptionsRetrieve).toHaveBeenCalledWith("sub_123")
            expect(mockCancelDowngrade).toHaveBeenCalledWith("user_123")
        })

        it.each(["canceled", "past_due"])(
            "keeps the downgrade running when an old invoice of a %s subscription is paid",
            async (status) => {
                mockSubscriptionsRetrieve.mockResolvedValue(personalSubscription(status) as never)

                const response = await post(`evt_paid_${status}`, "invoice.payment_succeeded", {
                    id: "in_old",
                    subscription: "sub_123",
                })

                expect(response.status).toBe(200)
                expect(mockUpsertStripeSubscription).toHaveBeenCalled()
                expect(mockCancelDowngrade).not.toHaveBeenCalled()
            },
        )

        it("does not stamp drop expiry or email while Stripe is still retrying (past_due)", async () => {
            mockSubscriptionsRetrieve.mockResolvedValue(personalSubscription("past_due") as never)

            const response = await post("evt_failed_past_due", "invoice.payment_failed", {
                id: "in_past_due",
                parent: { subscription_details: { subscription: "sub_123" } },
            })

            expect(response.status).toBe(200)
            expect(mockHandlePersonalSubscriptionLoss).not.toHaveBeenCalled()
            expect(mockDropUpdateMany).not.toHaveBeenCalled()
            expect(mockSendSubscriptionCanceledEmail).not.toHaveBeenCalled()
            expect(mockSendDowngradeWarningEmail).not.toHaveBeenCalled()
        })

        it("applies the personal loss once dunning gives up (unpaid)", async () => {
            mockSubscriptionsRetrieve.mockResolvedValue(personalSubscription("unpaid") as never)
            mockSubscriptionCount.mockResolvedValueOnce(0)

            const response = await post("evt_failed_unpaid", "invoice.payment_failed", {
                id: "in_unpaid",
                parent: { subscription_details: { subscription: "sub_123" } },
            })

            expect(response.status).toBe(200)
            expect(mockClaimSubscriptionLossNotification).toHaveBeenCalledWith("sub_123")
            expect(mockHandlePersonalSubscriptionLoss).toHaveBeenCalledWith("user_123", "test@example.com", {
                notify: true,
            })
        })

        it("suppresses the loss email on a repeated loss signal for the same subscription", async () => {
            mockSubscriptionsRetrieve.mockResolvedValue(personalSubscription("canceled") as never)
            mockSubscriptionCount.mockResolvedValueOnce(0)
            mockClaimSubscriptionLossNotification.mockResolvedValueOnce(false)

            const response = await post(
                "evt_deleted_again",
                "customer.subscription.deleted",
                personalSubscription("canceled"),
            )

            expect(response.status).toBe(200)
            expect(mockHandlePersonalSubscriptionLoss).toHaveBeenCalledWith("user_123", "test@example.com", {
                notify: false,
            })
        })

        it("skips the personal loss on payment failure when another personal subscription is active", async () => {
            mockSubscriptionsRetrieve.mockResolvedValue(personalSubscription("unpaid") as never)
            mockSubscriptionCount.mockResolvedValueOnce(1)

            const response = await post("evt_failed_unpaid_retained", "invoice.payment_failed", {
                id: "in_unpaid_retained",
                parent: { subscription_details: { subscription: "sub_123" } },
            })

            expect(response.status).toBe(200)
            expect(mockHandlePersonalSubscriptionLoss).not.toHaveBeenCalled()
            expect(mockClaimSubscriptionLossNotification).not.toHaveBeenCalled()
        })

        it("syncs the current Stripe state, not a stale customer.subscription.updated snapshot", async () => {
            const staleSnapshot = personalSubscription("unpaid")
            const current = { ...personalSubscription("active"), cancel_at_period_end: true }
            mockSubscriptionsRetrieve.mockResolvedValue(current as never)

            const response = await post("evt_stale_update", "customer.subscription.updated", staleSnapshot)

            expect(response.status).toBe(200)
            expect(mockSubscriptionsRetrieve).toHaveBeenCalledWith("sub_123")
            expect(mockUpsertStripeSubscription).toHaveBeenCalledWith("user_123", current)
            expect(mockHandlePersonalSubscriptionLoss).not.toHaveBeenCalled()
            expect(mockRecordDowngrade).not.toHaveBeenCalled()
        })

        it("cancels the downgrade when an update brings a lost subscription back", async () => {
            mockSubscriptionFindUnique.mockResolvedValue({
                status: "past_due", // how `unpaid` is stored
                userId: "user_123",
                organizationId: null,
                user: { id: "user_123", email: "test@example.com" },
            })
            mockSubscriptionsRetrieve.mockResolvedValue(personalSubscription("active") as never)

            const response = await post(
                "evt_update_recovered",
                "customer.subscription.updated",
                personalSubscription("active"),
            )

            expect(response.status).toBe(200)
            expect(mockCancelDowngrade).toHaveBeenCalledWith("user_123")
        })

        it("keeps another plan's downgrade when an update leaves the subscription active", async () => {
            mockSubscriptionsRetrieve.mockResolvedValue(personalSubscription("active") as never)

            const response = await post(
                "evt_update_still_active",
                "customer.subscription.updated",
                personalSubscription("active"),
            )

            expect(response.status).toBe(200)
            expect(mockCancelDowngrade).not.toHaveBeenCalled()
        })

        it("acknowledges an update for a subscription Stripe no longer has", async () => {
            const Stripe = (await import("stripe")).default
            mockSubscriptionsRetrieve.mockRejectedValue(
                new Stripe.errors.StripeInvalidRequestError({
                    type: "invalid_request_error",
                    code: "resource_missing",
                    message: "No such subscription",
                }),
            )

            const response = await post(
                "evt_update_missing",
                "customer.subscription.updated",
                personalSubscription("active"),
            )

            expect(response.status).toBe(200)
            expect(mockUpsertStripeSubscription).not.toHaveBeenCalled()
        })

        it("does not start the resource-deletion clock while an update reports dunning (past_due)", async () => {
            mockSubscriptionsRetrieve.mockResolvedValue(personalSubscription("past_due") as never)
            mockSubscriptionCount.mockResolvedValueOnce(0)

            const response = await post(
                "evt_update_past_due",
                "customer.subscription.updated",
                personalSubscription("past_due"),
            )

            expect(response.status).toBe(200)
            expect(mockRecordDowngrade).not.toHaveBeenCalled()
            expect(mockHandlePersonalSubscriptionLoss).not.toHaveBeenCalled()
            expect(mockClaimSubscriptionLossNotification).not.toHaveBeenCalled()
        })

        it("reads the abandoned plan from checkout metadata (webhook payloads carry no line_items)", async () => {
            mockUserFindUnique.mockResolvedValue({ email: "test@example.com" })

            const response = await post("evt_expired_metadata", "checkout.session.expired", {
                id: "cs_metadata_only",
                status: "expired",
                metadata: {
                    userId: "user_123",
                    priceId: "price_drop_pro_yearly",
                    product: "drop",
                    tier: "pro",
                    frequency: "yearly",
                },
            })

            expect(response.status).toBe(200)
            expect(mockTrackServerEvent).toHaveBeenCalledWith(
                "user_123",
                "checkout_expired",
                expect.objectContaining({
                    product: "drop",
                    tier: "pro",
                    frequency: "year",
                    price_id: "price_drop_pro_yearly",
                }),
            )
            expect(mockSendCheckoutRecoveryEmail).toHaveBeenCalledWith(
                "test@example.com",
                "user_123",
                { product: "drop", tier: "pro" },
                "checkout-recovery/cs_metadata_only",
            )
        })
    })
})
