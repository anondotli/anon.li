/** Where `?from=<product>` visitors land when no `callbackUrl` says otherwise. */
const PRODUCT_DASHBOARDS = new Map([
    ["alias", "/dashboard/alias"],
    ["drop", "/dashboard/drop"],
    ["form", "/dashboard/form"],
])

interface SearchParams {
    get(name: string): string | null
}

/** Pages that bounce signed-out users to sign in (setup, OAuth consent, team invitations) pass `callbackUrl`. */
function getCallbackUrl(searchParams: SearchParams): string | null {
    return searchParams.get("callbackUrl") ?? searchParams.get("callbackURL")
}

/** The requested post-login destination. Untrusted: LoginForm sanitizes it to an allowlisted path. */
export function getAuthDestination(searchParams: SearchParams): string | undefined {
    return getCallbackUrl(searchParams) ?? PRODUCT_DASHBOARDS.get(searchParams.get("from") ?? "")
}

/** Link between /login and /register that keeps where the visitor was heading. */
export function getAuthPageHref(pathname: "/login" | "/register", searchParams: SearchParams): string {
    const query = new URLSearchParams()
    const from = searchParams.get("from")
    const callbackUrl = getCallbackUrl(searchParams)
    if (from) query.set("from", from)
    if (callbackUrl) query.set("callbackUrl", callbackUrl)
    return query.size > 0 ? `${pathname}?${query.toString()}` : pathname
}
