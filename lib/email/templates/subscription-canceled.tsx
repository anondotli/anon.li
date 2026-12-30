import { EmailLayout } from "./layout"
import { EmailHeader, InfoBox, ContentRow, EmailCTA, emailColors } from "./primitives"
import { emailUrl } from "./styles"

interface SubscriptionCanceledEmailProps {
    /** Drops without an expiry that this loss put on an expiry date. */
    stampedDrops: number
    dropExpiryDate: string
    /** From this date Form responses are only kept for the free plan's retention. */
    formRetentionDate: string
    /** Billing page of whoever owns the plan (personal or team). */
    href: string
}

export function SubscriptionCanceledEmail({
    stampedDrops,
    dropExpiryDate,
    formRetentionDate,
    href,
}: SubscriptionCanceledEmailProps) {
    const filesAtRisk = stampedDrops > 0
    return (
        <EmailLayout
            title="Subscription Ended"
            preheader={
                filesAtRisk
                    ? "Your subscription has ended - renew before your files are deleted"
                    : "Your subscription has ended and your paid features are switched off"
            }
        >
            <EmailHeader icon="&#9888;&#65039;" iconBgColor={emailColors.cardBg} title="Subscription Ended" />
            <ContentRow padding="0 48px 32px">
                <p
                    style={{
                        margin: "0 0 24px",
                        fontSize: "15px",
                        lineHeight: 1.7,
                        color: emailColors.textMuted,
                        textAlign: "center",
                    }}
                >
                    Your anon.li subscription has been canceled or your payment could not be processed.
                </p>
            </ContentRow>
            <InfoBox variant="warning" withBorder>
                <p
                    style={{
                        margin: 0,
                        fontSize: "15px",
                        lineHeight: 1.6,
                        color: emailColors.warning,
                        textAlign: "center",
                    }}
                >
                    {filesAtRisk ? (
                        <>
                            <strong>
                                {stampedDrops} drop{stampedDrops !== 1 ? "s" : ""} without an expiry will be permanently
                                deleted on {dropExpiryDate}
                            </strong>{" "}
                            unless you renew. Other drops keep their current expiry.
                        </>
                    ) : (
                        <>
                            <strong>Your paid features have ended.</strong> Your existing drops keep their current
                            expiry.
                        </>
                    )}{" "}
                    From {formRetentionDate}, Form responses older than the free-plan retention window may be
                    automatically deleted unless you renew.
                </p>
            </InfoBox>
            <ContentRow padding="0 48px 32px">
                <p
                    style={{
                        margin: 0,
                        fontSize: "15px",
                        lineHeight: 1.7,
                        color: emailColors.textMuted,
                        textAlign: "center",
                    }}
                >
                    Renew your plan at any time to get your paid features back.
                </p>
            </ContentRow>
            <EmailCTA href={emailUrl(href)} text="Renew Subscription" />
        </EmailLayout>
    )
}
