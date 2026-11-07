import { redirect } from "next/navigation"

import { TeamCheckoutReturn } from "@/components/dashboard/team/team-checkout-return"
import { TeamManagement } from "@/components/dashboard/team/team-management"
import { getSession } from "@/lib/auth/session"
import { activeTeamSubscriptionWhere } from "@/lib/billing/subscription-entitlement"
import { FREE_TEAM_MEMBER_LIMIT } from "@/lib/org/seats"
import { prisma } from "@/lib/prisma"

export const metadata = {
    title: "Team",
    description: "Manage your team's members, plan, and settings.",
}

export default async function TeamPage() {
    const session = await getSession()
    if (!session?.user?.id) redirect("/login")

    // Plan facts come from the server — subscriptions aren't exposed through
    // authClient. Switching teams calls router.refresh(), which re-runs this
    // for the new active org.
    const orgId = session.activeOrganizationId
    const [subscription, organization] = orgId
        ? await Promise.all([
              prisma.subscription.findFirst({
                  where: activeTeamSubscriptionWhere(orgId),
                  orderBy: { seats: "desc" },
                  select: { seats: true, status: true, currentPeriodEnd: true, cancelAtPeriodEnd: true },
              }),
              prisma.organization.findUnique({
                  where: { id: orgId },
                  select: { keyRotationRecommendedAt: true, enforce2FA: true, orgKeyGeneration: true },
              }),
          ])
        : [null, null]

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
