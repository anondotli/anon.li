import { AUTO_BAN_STRIKES } from "@/lib/constants"

import { EmailLayout } from "./layout"
import { EmailHeader, InfoBox, FileInfoCard, AccentCard, EmailCTA, ContentRow, emailColors } from "./primitives"
import { emailUrl } from "./styles"

interface AliasTakedownEmailProps {
    aliasEmail: string
    reason: string
    strikeCount: number
    isBanned: boolean
}

export function AliasTakedownEmail({ aliasEmail, reason, strikeCount, isBanned }: AliasTakedownEmailProps) {
    const strikesRemaining = AUTO_BAN_STRIKES - strikeCount

    return (
        <EmailLayout
            title="Alias Disabled"
            preheader="An alias on your account has been disabled due to a policy violation"
        >
            <EmailHeader
                icon="&#9888;&#65039;"
                iconBgColor={emailColors.errorBg}
                title="Alias Disabled"
                subtitle="Your alias has been disabled due to a policy violation."
            />
            <InfoBox variant={isBanned ? "error" : "warning"}>
                {isBanned ? (
                    <p style={{ margin: 0, fontSize: "14px", fontWeight: 600, color: emailColors.error }}>
                        &#9940; Your account has been permanently suspended due to repeated violations.
                    </p>
                ) : (
                    <p style={{ margin: 0, fontSize: "14px", fontWeight: 600, color: emailColors.warning }}>
                        &#9888;&#65039; Strike {strikeCount} of {AUTO_BAN_STRIKES} -{" "}
                        {strikesRemaining === 1 ? "1 more violation" : `${strikesRemaining} more violations`} will
                        result in a permanent ban.
                    </p>
                )}
            </InfoBox>
            <FileInfoCard
                icon="&#9993;&#65039;"
                iconBgColor={emailColors.errorBg}
                title={aliasEmail}
                subtitle="This alias no longer forwards email, and you cannot turn it back on."
            />
            <AccentCard label="Reason" accentColor="#812b2a" bgColor="#1d1413">
                {reason}
            </AccentCard>
            <ContentRow padding="0 48px 48px">
                <p style={{ margin: "0 0 20px", fontSize: "14px", color: emailColors.textLight, lineHeight: 1.6 }}>
                    Please review our Acceptable Use Policy to understand our content guidelines.
                </p>
                <EmailCTA href={emailUrl("/docs/legal/aup")} variant="secondary">
                    View Acceptable Use Policy
                </EmailCTA>
            </ContentRow>
        </EmailLayout>
    )
}
