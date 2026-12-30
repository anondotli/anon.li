/**
 * Abuse-related emails: a reporter can get from the confirmation to the page
 * that looks up their token, and strike counts follow the automatic-ban limit.
 */
import { cleanup, render } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"

import { AUTO_BAN_STRIKES } from "@/lib/constants"
import { AliasTakedownEmail } from "@/lib/email/templates/alias-takedown"
import { DropTakedownEmail } from "@/lib/email/templates/drop-takedown"
import { FormTakedownEmail } from "@/lib/email/templates/form-takedown"
import { ReportConfirmationEmail } from "@/lib/email/templates/report-confirmation"

afterEach(() => {
    cleanup()
})

describe("ReportConfirmationEmail", () => {
    it("shows the token and links to the report page without putting the token in the URL", () => {
        const token = "0123456789abcdef0123456789abcdef"
        const { container } = render(<ReportConfirmationEmail trackingToken={token} />)

        expect(container.textContent).toContain(token)
        const link = container.querySelector("a[href$='/report']")
        expect(link?.textContent).toBe("Check Report Status")
        expect(container.querySelector(`a[href*='${token}']`)).toBeNull()
    })
})

describe("takedown emails", () => {
    it("names the alias and the reason to its owner", () => {
        const { container } = render(
            <AliasTakedownEmail aliasEmail="shop@anon.li" reason="Phishing" strikeCount={3} isBanned />,
        )
        expect(container.textContent).toContain("shop@anon.li")
        expect(container.textContent).toContain("Phishing")
        expect(container.textContent).toContain("Your account has been permanently suspended")
    })

    it.each([
        [
            "alias",
            <AliasTakedownEmail
                key="alias"
                aliasEmail="shop@anon.li"
                reason="Phishing"
                strikeCount={1}
                isBanned={false}
            />,
        ],
        ["drop", <DropTakedownEmail key="drop" fileId="d1" reason="Malware" strikeCount={1} isBanned={false} />],
        [
            "form",
            <FormTakedownEmail
                key="form"
                formId="f1"
                formTitle="Intake"
                reason="Phishing"
                strikeCount={1}
                isBanned={false}
            />,
        ],
    ])("states how many %s violations are left before a ban", (_kind, email) => {
        const { container } = render(email)
        expect(container.textContent).toContain(
            `Strike 1 of ${AUTO_BAN_STRIKES} - ${AUTO_BAN_STRIKES - 1} more violations`,
        )
    })
})
