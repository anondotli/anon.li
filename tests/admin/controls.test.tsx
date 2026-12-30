import { fireEvent, render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }))
vi.mock("@/actions/admin", () => ({}))

import { AliasActions } from "@/app/(admin)/admin/aliases/[aliasId]/alias-actions"
import { ApiKeyActions } from "@/app/(admin)/admin/api-keys/api-key-actions"
import { HeldCryptoPaymentAction } from "@/app/(admin)/admin/billing/held-crypto-payment-action"
import { OauthAppActions } from "@/app/(admin)/admin/oauth/[appId]/oauth-app-actions"
import { InvitationCancel, MemberActions } from "@/app/(admin)/admin/organizations/[orgId]/member-actions"
import { UserDetailClient } from "@/app/(admin)/admin/users/[userId]/user-detail-client"
import { ContentAccessCard } from "@/components/admin/report-review/content-access-card"

const now = new Date()

const user = {
    id: "user_1",
    email: "someone@example.com",
    name: null,
    isAdmin: false,
    banned: false,
    banReason: null,
    banAliasCreation: false,
    banFileUpload: false,
    tosViolations: 0,
    emailVerified: true,
    twoFactorEnabled: false,
    downgradedAt: null,
    storageUsed: "0",
    storageLimit: "0",
    storageLimitGrant: "0",
    createdAt: now,
    updatedAt: now,
    primarySubscription: null,
    subscriptions: [],
    cryptoPayments: [],
    deletionRequest: null,
    security: null,
    twoFactor: null,
    memberships: [],
    aliases: [],
    drops: [],
    _count: { aliases: 0, drops: 0, recipients: 0, domains: 0, apiKeys: 0, sessions: 0 },
}

describe("names of admin controls", () => {
    it("names the member controls after the member", () => {
        render(
            <MemberActions
                organizationId="org_1"
                member={{ userId: "user_1", role: "member", email: "someone@example.com" }}
            />,
        )

        expect(screen.getByRole("button", { name: "Remove someone@example.com" })).toBeTruthy()
        expect(screen.getByRole("combobox", { name: "Role of someone@example.com" })).toBeTruthy()
    })

    it("names the invitation, API key and decryption key buttons", () => {
        render(
            <>
                <InvitationCancel invitationId="invite_1" email="new@example.com" />
                <ApiKeyActions apiKey={{ id: "key_1", keyPrefix: "ak_1234" }} />
                <ContentAccessCard
                    report={{
                        id: "report_1",
                        serviceType: "drop",
                        resourceId: "drop_1",
                        reason: "malware",
                        description: "Bad file",
                        contactEmail: null,
                        decryptionKey: "secret",
                        reporterIp: "0123456789abcdef",
                        status: "pending",
                        reviewNotes: null,
                        actionTaken: null,
                        createdAt: now,
                        reviewedAt: null,
                        reviewedBy: null,
                    }}
                />
            </>,
        )

        expect(screen.getByRole("button", { name: "Cancel invitation to new@example.com" })).toBeTruthy()
        expect(screen.getByRole("button", { name: "Revoke API key ak_1234" })).toBeTruthy()
        expect(screen.getByRole("button", { name: "Copy decryption key" })).toBeTruthy()
    })

    it("names the icon buttons in the OAuth app table", () => {
        render(<OauthAppActions app={{ id: "app_1", name: "Mail client", disabled: false }} />)

        expect(screen.getByRole("button", { name: "Disable Mail client" })).toBeTruthy()
        expect(screen.getByRole("button", { name: "Delete Mail client" })).toBeTruthy()
    })

    it("names the switch that grants admin access", () => {
        render(<UserDetailClient user={user} />)

        expect(screen.getByRole("switch", { name: "Platform admin" })).toBeTruthy()
    })
})

describe("deleting an alias", () => {
    const alias = { id: "alias_1", email: "a@anon.li", active: true, takenDown: false, sharedDomain: true }

    it.each([
        ["an anon.li alias", {}, "only its former owner can create it again"],
        ["an anon.li alias that was taken down", { takenDown: true }, "nobody can create it again"],
        ["a custom-domain alias", { sharedDomain: false }, "Whoever controls its domain can create the address again"],
    ])("says who can create the address of %s again", (_kind, overrides, text) => {
        render(<AliasActions alias={{ ...alias, ...overrides }} />)
        fireEvent.click(screen.getByRole("button", { name: "Delete" }))

        expect(screen.getByRole("alertdialog", { name: "Delete Alias" }).textContent).toContain(text)
    })
})

describe("payment method on the user page", () => {
    /** Text next to the "Payment Method" label. */
    const paymentMethod = () => screen.getByText("Payment Method").nextElementSibling?.textContent

    it("is the provider of the primary subscription", () => {
        // Paid with crypto once, pays by card now.
        const cardPayer = {
            ...user,
            paymentMethod: "crypto",
            primarySubscription: {
                provider: "stripe",
                product: "bundle",
                tier: "plus",
                status: "active",
                currentPeriodEnd: null,
                cancelAtPeriodEnd: false,
                providerSubscriptionId: null,
            },
        }
        render(<UserDetailClient user={cardPayer} />)

        expect(paymentMethod()).toBe("stripe")
        expect(screen.queryByText(/crypto/)).toBeNull()
    })

    it("is none without a subscription", () => {
        const neverPaid = { ...user, paymentMethod: "stripe" }
        render(<UserDetailClient user={neverPaid} />)

        expect(paymentMethod()).toBe("none")
        expect(screen.queryByText("stripe")).toBeNull()
    })
})

describe("HeldCryptoPaymentAction", () => {
    it("explains both reasons for a held payment before activating it", () => {
        render(<HeldCryptoPaymentAction paymentId="payment_1" />)
        fireEvent.click(screen.getByRole("button", { name: "Activate" }))

        const dialog = screen.getByRole("alertdialog", { name: "Activate Held Crypto Payment" })
        expect(dialog.textContent).toMatch(/subscription_conflict: .*Cancel it in Stripe first/)
        expect(dialog.textContent).toMatch(/plan_change_unpriced: .*keeps all of the remaining time on the new plan/)
    })
})
