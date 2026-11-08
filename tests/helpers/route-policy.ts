import { apiErrorFromUnknown } from "@/lib/api/response"
import { orgScope, personalScope, type OrgRole } from "@/lib/auth/ownership"

interface FakePolicyContext {
    requestId?: string
    userId: string | null
    organizationId: string | null
    orgRole: OrgRole | null
}

type Handler<C> = (ctx: C & { request: Request }, routeContext: unknown) => Promise<Response>

/**
 * Stand-in for `@/lib/api/route-policy` in route tests: skips auth, CSRF and
 * rate limiting, but keeps the handler contract. The handler gets the test's
 * context plus the request, and a thrown typed error becomes the same error
 * response the real `withPolicy` sends.
 *
 * `getContext` is read on every request, so a test can change the context
 * after the mock is installed.
 *
 *     vi.mock("@/lib/api/route-policy", async () =>
 *         (await import("@/tests/helpers/route-policy")).fakeRoutePolicy(() => context),
 *     )
 */
export function fakeRoutePolicy<C extends FakePolicyContext>(getContext: () => C) {
    return {
        withPolicy: (_policy: unknown, handler: Handler<C>) => async (request: Request, routeContext?: unknown) => {
            const ctx = { requestId: "req_test", ...getContext() }
            try {
                return await handler({ ...ctx, request }, routeContext)
            } catch (error) {
                return apiErrorFromUnknown(error, ctx.requestId)
            }
        },
        scopeFromContext: (ctx: FakePolicyContext) => {
            if (!ctx.userId) throw new Error("fakeRoutePolicy: scopeFromContext needs a userId")
            return ctx.organizationId && ctx.orgRole
                ? orgScope(ctx.userId, ctx.organizationId, ctx.orgRole)
                : personalScope(ctx.userId)
        },
    }
}
