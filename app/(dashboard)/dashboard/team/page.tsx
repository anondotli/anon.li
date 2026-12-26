import { TeamCheckoutReturn } from "@/components/dashboard/team/team-checkout-return"
import { TeamManagement } from "@/components/dashboard/team/team-management"
import { requireDashboardSession } from "@/lib/auth/page-guard"
import { getTeamOverview } from "@/lib/data/organization"
import { FREE_TEAM_MEMBER_LIMIT } from "@/lib/org/seats"

export const metadata = {
    title: "Team",
    description: "Manage your team's members, plan, and settings.",
}

export default async function TeamPage() {
    const session = await requireDashboardSession()

    // Plan facts come from the server — subscriptions aren't exposed through
    // authClient. Switching teams calls router.refresh(), which re-runs this
    // for the new active org.
    const orgId = session.activeOrganizationId
    const { subscription, organization } = orgId
        ? await getTeamOverview(orgId)
        : { subscription: null, organization: null }

    return (
        <>
            {/* Stripe returns here (?success / ?canceled) from team checkout. */}
            <TeamCheckoutReturn subscribed={Boolean(subscription)} />
            <TeamManagement
                currentUserId={session.user.id}
                plan={subscription}
                seatLimit={subscription ? Math.max(subscription.seats, 1) : FREE_TEAM_MEMBER_LIMIT}
                keyRotationRecommended={Boolean(organization?.keyRotationRecommendedAt)}
                enforce2FA={Boolean(organization?.enforce2FA)}
                keyGeneration={organization?.orgKeyGeneration ?? 0}
            />
        </>
    )
}
