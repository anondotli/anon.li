import "server-only"

import { headers } from "next/headers"
import { notFound, redirect } from "next/navigation"
import { cache } from "react"

import { orgRequiresTwoFactorSetup, requiresTwoFactorChallenge } from "@/lib/auth/access-policy"
import { sanitizeAuthCallbackUrl } from "@/lib/auth/safe-callback-url"
import { getSession, type AppSession } from "@/lib/auth/session"
import { getAdminAccessUser } from "@/lib/data/admin/users"

/**
 * Page-level access guards. Every page under app/(dashboard) and app/(admin)
 * must await one of these before it reads anything: a layout check alone does
 * not protect a page. On a client-side navigation Next.js renders only the
 * segments the client says it lacks (`Next-Router-State-Tree`), so a request
 * that claims to have the layout already skips it and gets the page's data.
 *
 * tests/auth/page-guard.test.ts fails for a page without its guard. All are
 * cached, so the layout and its page share one check per request.
 */

/**
 * The signed-in session, past its 2FA challenge; otherwise redirects to complete
 * either. On its own only for pages that show no team resources and that a
 * member without 2FA needs when their team requires it, to enroll or leave.
 */
export const requireDashboardSession = cache(async (): Promise<AppSession> => {
    const session = await getSession()

    if (!session?.user?.id || requiresTwoFactorChallenge(session)) {
        const callbackUrl = encodeURIComponent(sanitizeAuthCallbackUrl((await headers()).get("x-pathname")))
        redirect(session?.user?.id ? `/2fa?callbackUrl=${callbackUrl}` : `/login?callbackUrl=${callbackUrl}`)
    }

    return session
})

/**
 * The session for a page that shows the active workspace's resources. A member
 * who hasn't set up the 2FA their team requires is sent to the settings, which
 * must not use this guard: they enroll there, or switch team in the header.
 */
export const requireWorkspaceSession = cache(async (): Promise<AppSession> => {
    const session = await requireDashboardSession()
    if (orgRequiresTwoFactorSetup(session)) redirect("/dashboard/settings")
    return session
})

/** An admin past 2FA. Everyone else gets a 404, which hides that the admin app exists. */
export const requireAdminPage = cache(async (): Promise<void> => {
    const session = await getSession()
    if (!session?.user?.id) notFound()

    // Read from the database rather than trusting the session's copy.
    const user = await getAdminAccessUser(session.user.id)
    if (!user?.isAdmin || user.banned) notFound()

    if (requiresTwoFactorChallenge(session)) notFound()

    // Admin is 2FA-enforced: an admin without 2FA enrolled is sent to enable it
    // (the user is already confirmed as an admin, so this leaks nothing).
    if (!session.user.twoFactorEnabled) {
        redirect("/dashboard/settings?required=admin-2fa#two-factor")
    }
})
