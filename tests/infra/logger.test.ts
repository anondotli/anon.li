import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { createLogger, sanitizeError, setErrorSink } from "@/lib/logger"

describe("logger redaction", () => {
    let infoSpy: ReturnType<typeof vi.spyOn>

    beforeEach(() => {
        vi.stubEnv("LOG_LEVEL", "debug")
        infoSpy = vi.spyOn(console, "info").mockImplementation(() => {})
    })

    afterEach(() => {
        vi.unstubAllEnvs()
        vi.restoreAllMocks()
    })

    function lastInfoMessage() {
        const call = infoSpy.mock.calls.at(-1)
        if (!call) throw new Error("console.info was not called")
        return String(call[0])
    }

    it("redacts sensitive keys before logging", () => {
        createLogger("test").info("created", {
            password: "supersecret123",
            token: "abc123",
            sessionToken: "xyz789",
            apiKey: "ak_1234567890abcdef",
            encryptionKey: "key123",
            stripeCustomerId: "cus_abc123",
            username: "user",
        })

        const output = lastInfoMessage()
        expect(output).toContain("[REDACTED]")
        expect(output).toContain('"username":"user"')
        expect(output).not.toContain("supersecret123")
        expect(output).not.toContain("abc123")
        expect(output).not.toContain("ak_1234567890abcdef")
        expect(output).not.toContain("cus_abc123")
    })

    it("sanitizes nested values, emails, URL params, and token-like strings", () => {
        createLogger("test").info("nested", {
            metadata: {
                email: "user@example.com",
                callback: "https://example.com/api?token=secret123&key=abc",
                opaque: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdef",
            },
        })

        const output = lastInfoMessage()
        expect(output).toContain("u***@example.com")
        expect(output).toContain("token=[REDACTED]")
        expect(output).toContain("key=[REDACTED]")
        expect(output).not.toContain("secret123")
        expect(output).not.toContain("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdef")
    })

    it("keeps record ids under known id keys, so a failure can be traced", () => {
        const cuid = "cmb1x2y3z0000abcd1234efgh"
        const authId = "Vb3kQ9sLmN7pR2tX8wY4zA6cD1eF5gHj"

        createLogger("test").info("revoke failed", {
            userId: cuid,
            organizationId: authId,
            team_id: cuid,
            mcp_client: authId,
        })

        expect(JSON.parse(lastInfoMessage().split("Data: ")[1]!)).toEqual({
            userId: cuid,
            organizationId: authId,
            team_id: cuid,
            mcp_client: authId,
        })
    })

    it("still redacts opaque values under other keys, secrets, and id keys holding something else", () => {
        const opaque = "cmb1x2y3z0000abcd1234efgh"

        createLogger("test").info("mixed", {
            reference: opaque,
            sessionId: opaque,
            apiKey: opaque,
            token: opaque,
            userId: "someone@example.com",
            dropId: "A".repeat(64),
        })

        const output = lastInfoMessage()
        expect(output).not.toContain(opaque)
        expect(output).not.toContain("someone@example.com")
        expect(output).not.toContain("A".repeat(64))
    })

    it("limits recursive sanitization depth", () => {
        let deep: Record<string, unknown> = { value: "leaf" }
        for (let i = 0; i < 15; i++) {
            deep = { nested: deep }
        }

        createLogger("test").info("deep", deep)

        expect(lastInfoMessage()).toContain("[MAX_DEPTH]")
    })

    it("redacts embedded credentials from error messages and stacks", () => {
        const error = new Error(
            "Request failed for user@example.com with Bearer bearer-secret " +
                "at postgresql://db-user:db-password@db.example.com/app?token=query-secret",
        )
        error.stack =
            `${error.name}: ${error.message}\n` +
            "    at request (https://api.example.com/run?access_token=stack-secret)"

        const sanitized = sanitizeError(error, true)
        const output = `${sanitized.message}\n${sanitized.stack}`

        expect(output).toContain("u***@example.com")
        expect(output).toContain("Bearer [REDACTED]")
        expect(output).toContain("[REDACTED]:[REDACTED]@db.example.com")
        expect(output).not.toContain("bearer-secret")
        expect(output).not.toContain("db-password")
        expect(output).not.toContain("query-secret")
        expect(output).not.toContain("stack-secret")
        expect(output).not.toContain("user@example.com")
    })

    it("leaves the customer's domain out of a DNS error", () => {
        const error = Object.assign(new Error("queryTxt ETIMEOUT customer.example"), { code: "ETIMEOUT" })

        expect(sanitizeError(error, false)).toMatchObject({ message: "queryTxt ETIMEOUT [REDACTED]", code: "ETIMEOUT" })
    })

    it("sanitizes secrets interpolated directly into log messages", () => {
        const logger = createLogger("MessageRedaction")
        logger.info("Login failed for user@example.com with Bearer live-secret")

        const output = lastInfoMessage()
        expect(output).toContain("u***@example.com")
        expect(output).toContain("Bearer [REDACTED]")
        expect(output).not.toContain("user@example.com")
        expect(output).not.toContain("live-secret")
    })
})

describe("logger error handling", () => {
    let warnSpy: ReturnType<typeof vi.spyOn>
    let errorSpy: ReturnType<typeof vi.spyOn>

    beforeEach(() => {
        vi.stubEnv("LOG_LEVEL", "debug")
        warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {})
        errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})
    })

    afterEach(() => {
        setErrorSink(null)
        vi.unstubAllEnvs()
        vi.restoreAllMocks()
    })

    function last(spy: ReturnType<typeof vi.spyOn>) {
        const call = spy.mock.calls.at(-1)
        if (!call) throw new Error("console method was not called")
        return String(call[0])
    }

    it("lifts an error passed inside data instead of serializing it as {}", () => {
        createLogger("test").warn("dedupe write failed", { dedupeKey: "k1", error: new Error("redis down") })

        const output = last(warnSpy)
        expect(output).toContain("Error: redis down")
        expect(output).toContain('"dedupeKey":"k1"')
        expect(output).not.toContain('"error":{}')
    })

    it("treats a context object passed in the error slot as data", () => {
        createLogger("test").error("quota check failed", { tier: "pro", error: new Error("timeout") })

        const output = last(errorSpy)
        expect(output).toContain("Error: timeout")
        expect(output).toContain('"tier":"pro"')
        expect(output).not.toContain("Unknown error occurred")
    })

    it("serializes errors nested deeper in data", () => {
        createLogger("test").warn("batch failed", { results: [{ id: "a", cause: new Error("boom") }] })

        expect(last(warnSpy)).toContain('"cause":{"message":"boom"}')
    })

    it("forwards the normalized error to the error sink", () => {
        const sink = vi.fn()
        setErrorSink(sink)
        const error = new Error("sink me")

        createLogger("ctx").error("failed", { userId: "u1", error })

        expect(sink).toHaveBeenCalledWith("ctx", "failed", error, { userId: "u1" })
    })

    it("still reports to the error sink when console output is silenced", () => {
        vi.stubEnv("LOG_LEVEL", "silent")
        const sink = vi.fn()
        setErrorSink(sink)

        createLogger("ctx").error("failed", new Error("quiet"))

        expect(errorSpy).not.toHaveBeenCalled()
        expect(sink).toHaveBeenCalledOnce()
    })

    it("drops entries below LOG_LEVEL", () => {
        vi.stubEnv("LOG_LEVEL", "error")

        createLogger("test").warn("ignored")

        expect(warnSpy).not.toHaveBeenCalled()
    })

    it("writes one JSON object per line in production", () => {
        vi.stubEnv("NODE_ENV", "production")

        createLogger("svc").warn("slow query", { ms: 1200, error: new Error("pool exhausted") })

        const output = last(warnSpy)
        expect(output).not.toContain("\n")
        expect(JSON.parse(output)).toMatchObject({
            level: "warn",
            context: "svc",
            message: "slow query",
            data: { ms: 1200 },
            error: { message: "pool exhausted" },
        })
    })
})
