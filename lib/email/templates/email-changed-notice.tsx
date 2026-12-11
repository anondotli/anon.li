import { EmailLayout } from "./layout"
import { EmailDivider, EmailHeader, FooterNote, InfoBox, emailColors } from "./primitives"

interface EmailChangedNoticeEmailProps {
    /** The account's new address, already passed through sanitizeEmailUserContent. */
    newEmail: string
    supportEmail: string
}

/** Sent to the PREVIOUS address after a change commits, so an unwanted change is noticed. */
export function EmailChangedNoticeEmail({ newEmail, supportEmail }: EmailChangedNoticeEmailProps) {
    return (
        <EmailLayout
            title="Your anon.li email address was changed"
            preheader="Your anon.li account now uses a different email address"
        >
            <EmailHeader
                icon="&#128274;"
                iconBgColor={emailColors.cardBg}
                title="Your email address was changed"
                subtitle="Your anon.li account now uses this address. Sign-in links, password resets and account emails go there from now on:"
            />
            <InfoBox>
                <p
                    style={{
                        margin: 0,
                        fontSize: "15px",
                        fontWeight: 600,
                        color: emailColors.text,
                        wordBreak: "break-all",
                    }}
                >
                    {newEmail}
                </p>
            </InfoBox>
            <InfoBox variant="warning" withBorder>
                <p style={{ margin: "0 0 8px", fontSize: "14px", fontWeight: 600, color: emailColors.warning }}>
                    Wasn&apos;t you?
                </p>
                <p style={{ margin: 0, fontSize: "14px", lineHeight: 1.7, color: emailColors.textMuted }}>
                    Contact us right away at {supportEmail} from this address so we can help you recover the account.
                </p>
            </InfoBox>
            <EmailDivider />
            <FooterNote>
                This is a one-time security notice. This address no longer receives anon.li account emails.
            </FooterNote>
        </EmailLayout>
    )
}
