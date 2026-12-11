import { EmailLayout } from "./layout"
import { EmailCTA, EmailDivider, EmailHeader, FooterNote, InfoBox, emailColors } from "./primitives"

interface EmailChangeConfirmationEmailProps {
    url: string
    /** The requested address, already passed through sanitizeEmailUserContent. */
    newEmail: string
}

/** Sent to the CURRENT account address: the first of the two email-change links. */
export function EmailChangeConfirmationEmail({ url, newEmail }: EmailChangeConfirmationEmailProps) {
    return (
        <EmailLayout
            title="Confirm your anon.li email change"
            preheader="Approve moving your anon.li account to a new email address"
        >
            <EmailHeader
                icon="&#9993;&#65039;"
                iconBgColor={emailColors.cardBg}
                title="Confirm your email change"
                subtitle="Someone signed in to your anon.li account asked to change its email address to:"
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
            <EmailCTA href={url} text="Confirm change" />
            <InfoBox variant="warning" withBorder>
                <p style={{ margin: "0 0 8px", fontSize: "14px", fontWeight: 600, color: emailColors.warning }}>
                    Didn&apos;t ask for this?
                </p>
                <p style={{ margin: 0, fontSize: "14px", lineHeight: 1.7, color: emailColors.textMuted }}>
                    Don&apos;t click the button. Someone may be signed in to your account: change your password and sign
                    out other sessions in your anon.li settings.
                </p>
            </InfoBox>
            <EmailDivider />
            <FooterNote>
                This link expires in 1 hour. After you confirm, we&apos;ll email the new address a link to finish the
                change. Until then, nothing changes.
            </FooterNote>
        </EmailLayout>
    )
}
