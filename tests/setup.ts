import { afterEach, vi } from "vitest"

// Prevent server-only from crashing in test environment
vi.mock("server-only", () => ({}))

// Mock @/lib/prisma globally so any test that transitively imports it never
// constructs a real client (Prisma 7 throws PrismaClientConstructorValidationError
// when DATABASE_URL is absent) or opens a connection. Per-file mocks override
// this stub with their specific implementations.
vi.mock("@/lib/prisma", () => ({
    prisma: {},
}))

// Mock @/lib/email/send globally so tests that transitively import it never render
// React Email templates or construct a Resend client. Per-file mocks override it.
vi.mock("@/lib/email/send", () => ({
    sendWelcomeEmail: vi.fn().mockResolvedValue({ success: true }),
    sendAccountVerificationEmail: vi.fn().mockResolvedValue({ success: true }),
    sendPasswordResetEmail: vi.fn().mockResolvedValue({ success: true }),
    sendEmailChangeConfirmationEmail: vi.fn().mockResolvedValue({ success: true }),
    sendEmailChangeVerificationEmail: vi.fn().mockResolvedValue({ success: true }),
    sendEmailChangedNoticeEmail: vi.fn().mockResolvedValue({ success: true }),
    sendSubscriptionCanceledEmail: vi.fn().mockResolvedValue({ success: true }),
    sendPaymentActionRequiredEmail: vi.fn().mockResolvedValue({ success: true }),
    sendDropExpiringEmail: vi.fn().mockResolvedValue({ success: true }),
    sendDownloadLimitReachedEmail: vi.fn().mockResolvedValue({ success: true }),
    sendDomainDeletedEmail: vi.fn().mockResolvedValue({ success: true }),
    sendDomainUnverifiedEmail: vi.fn().mockResolvedValue({ success: true }),
    sendMagicLinkEmail: vi.fn().mockResolvedValue({ success: true }),
    sendOrganizationInvitationEmail: vi.fn().mockResolvedValue({ success: true }),
    sendDropSharedEmail: vi.fn().mockResolvedValue({ success: true }),
    sendEmail: vi.fn().mockResolvedValue({ success: true }),
    sendRecipientVerificationEmail: vi.fn().mockResolvedValue({ success: true }),
    sendDowngradeWarningEmail: vi.fn().mockResolvedValue({ success: true }),
    sendResourcesScheduledForRemovalEmail: vi.fn().mockResolvedValue({ success: true }),
    sendResourcesDeletedEmail: vi.fn().mockResolvedValue({ success: true }),
    sendCryptoPaymentConfirmationEmail: vi.fn().mockResolvedValue({ success: true }),
    sendDripDay1Email: vi.fn().mockResolvedValue({ success: true }),
    sendDripDay3Email: vi.fn().mockResolvedValue({ success: true }),
    sendDripDay7Email: vi.fn().mockResolvedValue({ success: true }),
    sendDripDay14Email: vi.fn().mockResolvedValue({ success: true }),
    sendCryptoInvoiceReminderEmail: vi.fn().mockResolvedValue({ success: true }),
    sendCryptoInvoiceExpiredEmail: vi.fn().mockResolvedValue({ success: true }),
    sendPowerUserUpsellEmail: vi.fn().mockResolvedValue({ success: true }),
    sendCryptoRenewalReminderEmail: vi.fn().mockResolvedValue({ success: true }),
    sendCheckoutRecoveryEmail: vi.fn().mockResolvedValue({ success: true }),
    sendAbuseReportNotificationEmail: vi.fn().mockResolvedValue({ success: true }),
    sendReportConfirmationEmail: vi.fn().mockResolvedValue({ success: true }),
    sendReportResolvedEmail: vi.fn().mockResolvedValue({ success: true }),
    sendDropTakedownEmail: vi.fn().mockResolvedValue({ success: true }),
    sendFormTakedownEmail: vi.fn().mockResolvedValue({ success: true }),
    sendAbuseWarningEmail: vi.fn().mockResolvedValue({ success: true }),
}))

// Keep test output readable; tests that assert on log output opt back in with
// vi.stubEnv('LOG_LEVEL', 'debug').
process.env.LOG_LEVEL ??= "silent"
process.env.NEXT_PUBLIC_APP_URL ??= "http://localhost:3000"
// Infra/crypto config is required in all environments (see lib/env.ts). Seed
// fake-but-valid values so modules that read them at import/use don't break. The
// Upstash REST client makes no network call at construction, and tests that
// exercise rate limiting / Redis idempotency mock @upstash/redis or @/lib/infra/rate-limit.
process.env.UPSTASH_REDIS_REST_URL ??= "https://test.upstash.io"
process.env.UPSTASH_REDIS_REST_TOKEN ??= "test_token"
process.env.TURNSTILE_SECRET_KEY ??= "test_turnstile_secret"
process.env.STRIPE_SECRET_KEY ??= "sk_test_vitest"
process.env.IP_HASH_PEPPER ??= "test-ip-pepper-with-at-least-thirty-two-characters"
process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ??= "test_turnstile_site_key"
process.env.REPORT_ENCRYPTION_KEY ??= "a".repeat(64)
process.env.DKIM_ENCRYPTION_KEY ??= "b".repeat(64)
// Stripe price IDs: lib/billing/stripe-prices.ts reads these at call time.
process.env.STRIPE_BUNDLE_PLUS_MONTHLY_PRICE_ID ??= "price_bundle_plus_monthly"
process.env.STRIPE_BUNDLE_PLUS_YEARLY_PRICE_ID ??= "price_bundle_plus_yearly"
process.env.STRIPE_BUNDLE_PRO_MONTHLY_PRICE_ID ??= "price_bundle_pro_monthly"
process.env.STRIPE_BUNDLE_PRO_YEARLY_PRICE_ID ??= "price_bundle_pro_yearly"
process.env.STRIPE_ALIAS_PLUS_MONTHLY_PRICE_ID ??= "price_alias_plus_monthly"
process.env.STRIPE_ALIAS_PLUS_YEARLY_PRICE_ID ??= "price_alias_plus_yearly"
process.env.STRIPE_ALIAS_PRO_MONTHLY_PRICE_ID ??= "price_alias_pro_monthly"
process.env.STRIPE_ALIAS_PRO_YEARLY_PRICE_ID ??= "price_alias_pro_yearly"
process.env.STRIPE_DROP_PLUS_MONTHLY_PRICE_ID ??= "price_drop_plus_monthly"
process.env.STRIPE_DROP_PLUS_YEARLY_PRICE_ID ??= "price_drop_plus_yearly"
process.env.STRIPE_DROP_PRO_MONTHLY_PRICE_ID ??= "price_drop_pro_monthly"
process.env.STRIPE_DROP_PRO_YEARLY_PRICE_ID ??= "price_drop_pro_yearly"
process.env.STRIPE_FORM_PLUS_MONTHLY_PRICE_ID ??= "price_form_plus_monthly"
process.env.STRIPE_FORM_PLUS_YEARLY_PRICE_ID ??= "price_form_plus_yearly"
process.env.STRIPE_FORM_PRO_MONTHLY_PRICE_ID ??= "price_form_pro_monthly"
process.env.STRIPE_FORM_PRO_YEARLY_PRICE_ID ??= "price_form_pro_yearly"
process.env.STRIPE_BUSINESS_MONTHLY_PRICE_ID ??= "price_business_monthly"
process.env.STRIPE_BUSINESS_YEARLY_PRICE_ID ??= "price_business_yearly"

// Node 25+ ships its own Web Storage globals, which are unusable (undefined)
// without --localstorage-file and shadow jsdom's implementation. Point the
// globals back at jsdom's storage so browser-side tests behave like a browser.
const jsdomWindow = (globalThis as { jsdom?: { window: Window } }).jsdom?.window
if (jsdomWindow) {
    for (const key of ["localStorage", "sessionStorage"] as const) {
        Object.defineProperty(globalThis, key, {
            configurable: true,
            get: () => jsdomWindow[key],
        })
    }
}

// DOM shims below apply only to jsdom tests (`*.test.tsx` or files with a
// `@vitest-environment jsdom` docblock); node-environment tests skip them.

// Mock matchMedia
if (typeof window !== "undefined") {
    Object.defineProperty(window, "matchMedia", {
        writable: true,
        value: vi.fn().mockImplementation((query) => ({
            matches: false,
            media: query,
            onchange: null,
            addListener: vi.fn(), // deprecated
            removeListener: vi.fn(), // deprecated
            addEventListener: vi.fn(),
            removeEventListener: vi.fn(),
            dispatchEvent: vi.fn(),
        })),
    })
}

// Mock ResizeObserver
if (typeof window !== "undefined") {
    globalThis.ResizeObserver = vi.fn().mockImplementation(() => ({
        observe: vi.fn(),
        unobserve: vi.fn(),
        disconnect: vi.fn(),
    }))
}

// Testing Library only auto-registers cleanup when Vitest globals are enabled
// (they aren't here). Unmount after every DOM test so no React work scheduled by
// a finished test runs after its jsdom environment is torn down.
if (jsdomWindow) {
    afterEach(async () => {
        const { cleanup } = await import("@testing-library/react")
        cleanup()
    })
}
