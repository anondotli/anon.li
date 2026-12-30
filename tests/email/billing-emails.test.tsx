/** Billing emails say only what really happens to the customer's files and money. */
import { cleanup, render } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"

import { CryptoPaymentReviewEmail } from "@/lib/email/templates/crypto-payment-review"
import { FormRetentionNoticeEmail } from "@/lib/email/templates/form-retention-notice"
import { SubscriptionCanceledEmail } from "@/lib/email/templates/subscription-canceled"

afterEach(() => {
    cleanup()
})

describe("subscription canceled email", () => {
    const dates = { dropExpiryDate: "January 9, 2027", formRetentionDate: "January 16, 2027" }

    it("announces deletion only for drops that got an expiry date", () => {
        const { container } = render(
            <SubscriptionCanceledEmail stampedDrops={2} {...dates} href="/dashboard/billing" />,
        )

        expect(container.textContent).toContain(
            "2 drops without an expiry will be permanently deleted on January 9, 2027",
        )
        expect(container.textContent).toContain("From January 16, 2027, Form responses")
    })

    it("does not threaten to delete files when none are affected", () => {
        const { container } = render(<SubscriptionCanceledEmail stampedDrops={0} {...dates} href="/dashboard/team" />)

        expect(container.textContent).not.toContain("permanently deleted")
        expect(container.textContent).not.toContain("January 9, 2027")
        expect(container.textContent).toContain("Your existing drops keep their current expiry")
        expect(container.querySelector('a[href$="/dashboard/team"]')).not.toBeNull()
    })
})

describe("form retention notice email", () => {
    const notice = { retentionDays: 90, deletionDate: "January 9, 2027" }

    it("says how many responses are deleted, from when, and how to keep them", () => {
        const { container } = render(<FormRetentionNoticeEmail responses={1204} {...notice} team={false} />)

        expect(container.textContent).toContain("Your plan now keeps Form responses for 90 days")
        expect(container.textContent).toContain(
            "From January 9, 2027, responses older than that will be permanently deleted, including attached files.",
        )
        expect(container.textContent).toContain("This affects 1,204 responses.")
        expect(container.textContent).toContain(
            "switch to a plan that keeps responses for longer before that date, or export them",
        )
        expect(container.querySelector('a[href$="/dashboard/billing"]')).not.toBeNull()
    })

    it("speaks about the team's plan to team admins", () => {
        const { container } = render(<FormRetentionNoticeEmail responses={1} {...notice} team />)

        expect(container.textContent).toContain("Your team's plan now keeps")
        expect(container.textContent).toContain("This affects 1 response.")
        expect(container.querySelector('a[href$="/dashboard/team"]')).not.toBeNull()
    })
})

describe("crypto payment review email", () => {
    it("names the card subscription only when that is the reason", () => {
        const conflict = render(<CryptoPaymentReviewEmail product="bundle" tier="pro" reason="subscription_conflict" />)
        expect(conflict.container.textContent).toContain("active card subscription")

        const change = render(<CryptoPaymentReviewEmail product="bundle" tier="pro" reason="plan_change_unpriced" />)
        expect(change.container.textContent).not.toContain("card subscription")
        expect(change.container.textContent).toContain("Your current plan keeps running")
        expect(change.container.textContent).toContain("Bundle Pro")
    })
})
