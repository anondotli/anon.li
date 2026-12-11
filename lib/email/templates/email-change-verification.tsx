import { EmailLayout } from "./layout"
import { EmailCTA, EmailDivider, EmailHeader, FooterNote, emailColors } from "./primitives"

interface EmailChangeVerificationEmailProps {
    url: string
}

/** Sent to the NEW address once the current one has confirmed: clicking it commits the change. */
export function EmailChangeVerificationEmail({ url }: EmailChangeVerificationEmailProps) {
    return (
        <EmailLayout
            title="Confirm your new anon.li email address"
            preheader="One click to finish moving your anon.li account to this address"
        >
            <EmailHeader
                icon="&#9993;&#65039;"
                iconBgColor={emailColors.cardBg}
                title="Confirm your new email address"
                subtitle="Finish moving your anon.li account to this address. You'll sign in with it from now on."
            />
            <EmailCTA href={url} text="Confirm new address" />
            <EmailDivider />
            <FooterNote>
                This link expires in 1 hour. If you didn&apos;t ask to use this address for an anon.li account, you can
                ignore this email and nothing will change.
            </FooterNote>
        </EmailLayout>
    )
}
