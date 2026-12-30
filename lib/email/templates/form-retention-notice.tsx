import { EmailLayout } from "./layout"
import { EmailHeader, InfoBox, ContentRow, EmailCTA, emailColors } from "./primitives"
import { emailUrl } from "./styles"

interface FormRetentionNoticeEmailProps {
    /** Responses that will be past the limit on the deletion date. */
    responses: number
    retentionDays: number
    deletionDate: string
    team: boolean
}

export function FormRetentionNoticeEmail({
    responses,
    retentionDays,
    deletionDate,
    team,
}: FormRetentionNoticeEmailProps) {
    return (
        <EmailLayout
            title="Form Responses Will Be Deleted"
            preheader={`Older Form responses will be deleted from ${deletionDate}`}
        >
            <EmailHeader
                icon="&#9888;&#65039;"
                iconBgColor={emailColors.warningBg}
                title="Form Responses Will Be Deleted"
            />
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
                    {team ? "Your team's plan" : "Your plan"} now keeps Form responses for {retentionDays} days.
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
                    <strong>
                        From {deletionDate}, responses older than that will be permanently deleted, including attached
                        files.
                    </strong>{" "}
                    This affects {responses.toLocaleString("en-US")} response{responses !== 1 ? "s" : ""}.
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
                    To keep them, {team ? "renew the team's plan" : "switch to a plan that keeps responses for longer"}{" "}
                    before that date, or export them from your dashboard.
                </p>
            </ContentRow>
            <EmailCTA href={emailUrl(team ? "/dashboard/team" : "/dashboard/billing")} text="View Plan" />
        </EmailLayout>
    )
}
