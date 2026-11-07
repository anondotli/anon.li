/**
 *
 * Domain lifecycle emails state the real cleanup grace period.
 */
import { cleanup, render } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"

import { REVOKED_DOMAIN_GRACE_DAYS } from "@/lib/constants"
import { DomainDeletedEmail } from "@/lib/email/templates/domain-deleted"
import { DomainUnverifiedEmail } from "@/lib/email/templates/domain-unverified"

afterEach(() => {
    cleanup()
})

describe("domain emails", () => {
    it("tells the owner how long they have to re-verify", () => {
        const { container } = render(<DomainUnverifiedEmail domain="example.com" />)

        expect(container.textContent).toContain(`within ${REVOKED_DOMAIN_GRACE_DAYS} days`)
        expect(container.textContent).toContain("example.com")
    })

    it("explains both deletion causes, including the revoked-domain grace period", () => {
        const { container } = render(<DomainDeletedEmail domain="example.com" />)

        expect(container.textContent).toContain("within 24 hours")
        expect(container.textContent).toContain(`within ${REVOKED_DOMAIN_GRACE_DAYS} days`)
    })
})
