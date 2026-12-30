"use client"

import { Loader2 } from "lucide-react"
import { useState } from "react"
import { z } from "zod"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

const REPORT_STATUS = {
    pending: { label: "Waiting for review", detail: "We have your report and will review it." },
    reviewed: { label: "In review", detail: "We have looked at your report but haven't closed it yet." },
    resolved: { label: "Resolved", detail: "We reviewed the reported content and took action." },
    dismissed: {
        label: "Closed",
        detail: "We reviewed the reported content and found that it does not violate our policies. No action was taken.",
    },
} as const

const ReportStatusSchema = z.object({
    status: z.enum(["pending", "reviewed", "resolved", "dismissed"]),
    createdAt: z.iso.datetime(),
})
type ReportStatus = z.infer<typeof ReportStatusSchema>

const INVALID_TOKEN = "That isn't a tracking token. A token has 32 characters: digits and the letters a to f."

function errorMessage(httpStatus: number): string {
    if (httpStatus === 400) return INVALID_TOKEN
    if (httpStatus === 404) return "We can't find a report with this token. Check that you copied all of it."
    if (httpStatus === 429) return "Too many checks in a short time. Wait a minute, then try again."
    return "We couldn't check the status right now. Please try again later."
}

export function ReportStatusForm() {
    const [token, setToken] = useState("")
    const [isChecking, setIsChecking] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [report, setReport] = useState<ReportStatus | null>(null)

    const checkStatus = async () => {
        setError(null)
        setReport(null)

        const trackingToken = token.trim().toLowerCase()
        if (!/^[0-9a-f]{32}$/.test(trackingToken)) {
            setError(INVALID_TOKEN)
            return
        }

        setIsChecking(true)
        try {
            const response = await fetch(`/api/abuse/status?token=${trackingToken}`, { cache: "no-store" })
            if (!response.ok) {
                setError(errorMessage(response.status))
                return
            }
            setReport(ReportStatusSchema.parse(await response.json()))
        } catch {
            setError("We couldn't check the status. Check your connection and try again.")
        } finally {
            setIsChecking(false)
        }
    }

    return (
        <form
            className="mx-auto max-w-md space-y-4"
            onSubmit={(e) => {
                e.preventDefault()
                void checkStatus()
            }}
        >
            <div className="space-y-2">
                <Label htmlFor="report-tracking-token">Tracking token</Label>
                <div className="flex flex-col gap-2 sm:flex-row">
                    {/* No `name`: if the form is submitted before the page is
                        interactive, the browser must not put the token in the URL. */}
                    <Input
                        id="report-tracking-token"
                        value={token}
                        onChange={(e) => setToken(e.target.value)}
                        className="font-mono"
                        autoComplete="off"
                        autoCapitalize="none"
                        spellCheck={false}
                        required
                        aria-invalid={error ? true : undefined}
                        aria-describedby={error ? "report-status-error" : undefined}
                    />
                    <Button type="submit" variant="outline" disabled={isChecking}>
                        {isChecking && <Loader2 className="h-4 w-4 animate-spin" />}
                        {isChecking ? "Checking..." : "Check status"}
                    </Button>
                </div>
            </div>

            {error && (
                <p id="report-status-error" role="alert" className="text-sm text-destructive">
                    {error}
                </p>
            )}

            <div role="status">
                {report && (
                    <div className="space-y-1 rounded-lg border bg-muted/50 p-4 text-sm">
                        <p className="font-medium">{REPORT_STATUS[report.status].label}</p>
                        <p className="text-muted-foreground">{REPORT_STATUS[report.status].detail}</p>
                        <p className="text-muted-foreground">
                            Filed on {new Date(report.createdAt).toLocaleDateString("en-US", { dateStyle: "long" })}
                        </p>
                    </div>
                )}
            </div>
        </form>
    )
}
