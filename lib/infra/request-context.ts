import "server-only"

import { AsyncLocalStorage } from "node:async_hooks"

import { setRequestIdSource } from "@/lib/logger"

/**
 * Per-request context for code that has no request object at hand (the
 * logger above all). Route wrappers run each handler inside it.
 */

interface RequestContext {
    requestId: string
}

const storage = new AsyncLocalStorage<RequestContext>()

export function runWithRequestId<T>(requestId: string, fn: () => T): T {
    return storage.run({ requestId }, fn)
}

/** The current request's id, or undefined outside a request (cron fan-out, scripts, tests). */
export function currentRequestId(): string | undefined {
    return storage.getStore()?.requestId
}

setRequestIdSource(currentRequestId)
