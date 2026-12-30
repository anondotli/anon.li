"use client"

import { AlertTriangle, Send, Mail, FileIcon, ClipboardList, Loader2, CheckCircle2, Copy } from "lucide-react"
import { useSearchParams } from "next/navigation"
import { useState } from "react"
import { z } from "zod"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { Turnstile } from "@/components/ui/turnstile"
import { useClipboard } from "@/hooks/use-clipboard"
import { publicEnv } from "@/lib/public-env"

type ServiceType = "alias" | "drop" | "form"
type AbuseReason = "spam" | "illegal" | "harassment" | "copyright" | "malware" | "other"

interface ReportFormData {
    serviceType: ServiceType | ""
    resourceId: string
    reason: AbuseReason | ""
    description: string
    contactEmail: string
    decryptionKey?: string
}

const turnstileSiteKey = publicEnv.NEXT_PUBLIC_TURNSTILE_SITE_KEY
const ServiceTypeSchema = z.enum(["alias", "drop", "form"])
const AbuseResponseSchema = z
    .object({
        trackingToken: z.string().regex(/^[a-f0-9]{32}$/),
    })
    .passthrough()

export function ReportAbuseForm() {
    const searchParams = useSearchParams()
    const requestedService = ServiceTypeSchema.safeParse(searchParams.get("service"))
    const [formData, setFormData] = useState<ReportFormData>({
        serviceType: requestedService.success ? requestedService.data : "",
        resourceId: searchParams.get("id") || "",
        reason: "",
        description: "",
        contactEmail: "",
        decryptionKey: "",
    })
    const [isSubmitting, setIsSubmitting] = useState(false)
    const [submitted, setSubmitted] = useState(false)
    const [trackingToken, setTrackingToken] = useState<string | null>(null)
    const [turnstileToken, setTurnstileToken] = useState<string | null>(null)
    const [turnstileRequested, setTurnstileRequested] = useState(false)
    const [turnstileRenderKey, setTurnstileRenderKey] = useState(0)
    // Auto-submit once the challenge passes, except right after a server error:
    // the retry must wait for an explicit click, or an always-failing request
    // would loop through auto-solving challenges.
    const [submitAfterVerify, setSubmitAfterVerify] = useState(true)
    const { copied, copy } = useClipboard()

    const [error, setError] = useState<string | null>(null)

    const resetTurnstile = () => {
        setTurnstileToken(null)
        setTurnstileRenderKey((key) => key + 1)
    }

    const isValidEmail = (email: string): boolean => {
        if (email.length > 254) return false
        return z.string().email().safeParse(email).success
    }

    const submitReport = async (verifiedTurnstileToken?: string) => {
        setError(null)

        if (!formData.serviceType || !formData.resourceId || !formData.reason || !formData.description) {
            setError("Please fill in all required fields.")
            return
        }

        if (formData.resourceId.trim().length < 2) {
            setError("Please provide a valid resource identifier (at least 2 characters).")
            return
        }

        if (formData.serviceType === "drop" && (!formData.decryptionKey || formData.decryptionKey.trim().length < 1)) {
            setError("Please provide the decryption key or password.")
            return
        }

        if (formData.description.trim().length < 20) {
            setError("Please provide a description with at least 20 characters.")
            return
        }

        if (formData.contactEmail && !isValidEmail(formData.contactEmail)) {
            setError("Please provide a valid email address or leave it empty.")
            return
        }

        const tokenForSubmit = verifiedTurnstileToken ?? turnstileToken
        if (!tokenForSubmit) {
            setSubmitAfterVerify(true)
            setTurnstileRequested(true)
            return
        }

        setIsSubmitting(true)

        try {
            const response = await fetch("/api/abuse", {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                },
                body: JSON.stringify({
                    ...formData,
                    turnstileToken: tokenForSubmit,
                }),
            })

            const result: unknown = await response.json().catch(() => null)

            if (!response.ok) {
                if (response.status === 429) {
                    throw new Error("Too many reports submitted. Please try again later.")
                }
                const message =
                    result && typeof result === "object" && "error" in result
                        ? (result as { error?: unknown }).error
                        : null
                throw new Error(typeof message === "string" ? message : "Failed to submit report")
            }

            const parsed = AbuseResponseSchema.safeParse(result)
            if (!parsed.success) throw new Error("Server returned an invalid report response")
            setTrackingToken(parsed.data.trackingToken)
            setSubmitted(true)
        } catch (err) {
            setError(err instanceof Error ? err.message : "Failed to submit report. Please try again.")
            // Turnstile tokens are single-use and the server already consumed
            // this one: get a fresh challenge so a retry can succeed.
            setSubmitAfterVerify(false)
            resetTurnstile()
            setTurnstileRequested(true)
        } finally {
            setIsSubmitting(false)
        }
    }

    const handleTurnstileVerify = (token: string) => {
        setTurnstileToken(token)
        setTurnstileRequested(false)
        if (submitAfterVerify) void submitReport(token)
    }

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault()
        void submitReport()
    }

    const copyTrackingToken = () => {
        if (trackingToken) {
            void copy(trackingToken)
        }
    }

    if (submitted) {
        return (
            <Card className="mx-auto max-w-2xl">
                <CardHeader className="text-center">
                    <CheckCircle2 className="mx-auto mb-4 h-16 w-16 text-green-500" />
                    <CardTitle className="text-2xl">Report Submitted</CardTitle>
                    <CardDescription className="text-base">
                        Thank you for your report. Our team will review it and take appropriate action.
                        {formData.contactEmail && " We'll contact you if we need more information."}
                    </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                    {trackingToken && (
                        <div className="space-y-2 rounded-lg border bg-muted/50 p-4">
                            <Label className="text-sm text-muted-foreground">Tracking Token</Label>
                            <div className="flex items-center gap-2">
                                <code className="flex-1 rounded bg-background p-2 text-center font-mono text-sm">
                                    {trackingToken}
                                </code>
                                <Button variant="outline" size="sm" onClick={copyTrackingToken}>
                                    <Copy className="h-4 w-4" />
                                    {copied ? "Copied" : "Copy"}
                                </Button>
                            </div>
                            <p className="text-xs text-muted-foreground">
                                Save this token. To check the status of your report later, enter it at{" "}
                                <a href="#report-status" className="text-primary hover:underline">
                                    anon.li/report
                                </a>
                                .
                            </p>
                        </div>
                    )}
                    <div className="text-center">
                        <Button
                            variant="outline"
                            onClick={() => {
                                setSubmitted(false)
                                setTrackingToken(null)
                                setTurnstileToken(null)
                                setTurnstileRequested(false)
                                setTurnstileRenderKey((key) => key + 1)
                                setFormData({
                                    serviceType: "",
                                    resourceId: "",
                                    reason: "",
                                    description: "",
                                    contactEmail: "",
                                    decryptionKey: "",
                                })
                            }}
                        >
                            Submit Another Report
                        </Button>
                    </div>
                </CardContent>
            </Card>
        )
    }

    const reasonLabels: Record<AbuseReason, string> = {
        spam: "Spam or Phishing",
        illegal: "Illegal Content",
        harassment: "Harassment or Threats",
        copyright: "Copyright Infringement",
        malware: "Malware or Virus",
        other: "Other",
    }

    return (
        <Card className="mx-auto max-w-2xl">
            <CardHeader>
                <div className="mb-2 flex items-center gap-3">
                    <div className="rounded-lg bg-destructive/10 p-2">
                        <AlertTriangle className="h-6 w-6 text-destructive" />
                    </div>
                    <CardTitle className="text-2xl">Report Abuse</CardTitle>
                </div>
                <CardDescription className="text-base">
                    Help us keep anon.li safe. Report any content that violates our terms of service. All reports are
                    reviewed by our team.
                </CardDescription>
            </CardHeader>
            <CardContent>
                <form onSubmit={handleSubmit} className="space-y-6">
                    {/* Service Type */}
                    <div className="space-y-2">
                        <Label htmlFor="serviceType">Service *</Label>
                        <Select
                            value={formData.serviceType}
                            onValueChange={(value: ServiceType) =>
                                setFormData({ ...formData, serviceType: value, resourceId: "" })
                            }
                        >
                            <SelectTrigger id="serviceType">
                                <SelectValue placeholder="Select service" />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="alias">
                                    <div className="flex items-center gap-2">
                                        <Mail className="h-4 w-4" />
                                        <span>anon.li Alias</span>
                                    </div>
                                </SelectItem>
                                <SelectItem value="drop">
                                    <div className="flex items-center gap-2">
                                        <FileIcon className="h-4 w-4" />
                                        <span>anon.li Drop</span>
                                    </div>
                                </SelectItem>
                                <SelectItem value="form">
                                    <div className="flex items-center gap-2">
                                        <ClipboardList className="h-4 w-4" />
                                        <span>anon.li Form</span>
                                    </div>
                                </SelectItem>
                            </SelectContent>
                        </Select>
                    </div>

                    {/* Resource ID */}
                    <div className="space-y-2">
                        <Label htmlFor="resourceId">
                            {formData.serviceType === "alias"
                                ? "Email Alias or Address *"
                                : formData.serviceType === "drop"
                                  ? "Drop ID or URL *"
                                  : formData.serviceType === "form"
                                    ? "Form ID or URL *"
                                    : "Resource Identifier *"}
                        </Label>
                        <Input
                            id="resourceId"
                            value={formData.resourceId}
                            onChange={(e) => {
                                const value = e.target.value
                                if (formData.serviceType === "drop" && value.includes("#")) {
                                    const [url, ...rest] = value.split("#")
                                    const key = rest.join("#")
                                    setFormData({
                                        ...formData,
                                        resourceId: url || "",
                                        decryptionKey: key,
                                    })
                                } else {
                                    setFormData({ ...formData, resourceId: value })
                                }
                            }}
                            placeholder={
                                formData.serviceType === "alias"
                                    ? "e.g., spam@example.anon.li or the email you received"
                                    : formData.serviceType === "drop"
                                      ? "e.g., https://anon.li/d/abc123 or just abc123"
                                      : formData.serviceType === "form"
                                        ? "e.g., https://anon.li/f/abc123 or just abc123"
                                        : "Select a service first"
                            }
                            disabled={!formData.serviceType}
                            maxLength={500}
                        />
                        <p className="text-xs text-muted-foreground">
                            {formData.serviceType === "drop"
                                ? "You can paste the full URL or just the file ID from the URL."
                                : formData.serviceType === "alias"
                                  ? "Provide the alias address or any identifying information."
                                  : formData.serviceType === "form"
                                    ? "You can paste the full URL or just the form ID."
                                    : ""}
                        </p>
                    </div>

                    {/* Decryption Key (Drop only) */}
                    {formData.serviceType === "drop" && (
                        <div className="space-y-2">
                            <Label htmlFor="decryptionKey">Decryption Key or Password *</Label>
                            <Input
                                id="decryptionKey"
                                value={formData.decryptionKey || ""}
                                onChange={(e) => setFormData({ ...formData, decryptionKey: e.target.value })}
                                placeholder="e.g., key-123456 or password used to decrypt"
                                maxLength={500}
                                autoComplete="off"
                            />
                            <p className="text-xs text-muted-foreground">
                                We need the key or password to inspect the drop content.
                            </p>
                        </div>
                    )}

                    {/* Reason */}
                    <div className="space-y-2">
                        <Label htmlFor="reason">Reason for Report *</Label>
                        <Select
                            value={formData.reason}
                            onValueChange={(value: AbuseReason) => setFormData({ ...formData, reason: value })}
                        >
                            <SelectTrigger id="reason">
                                <SelectValue placeholder="Select reason" />
                            </SelectTrigger>
                            <SelectContent>
                                {(Object.keys(reasonLabels) as AbuseReason[]).map((key) => (
                                    <SelectItem key={key} value={key}>
                                        {reasonLabels[key]}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </div>

                    {/* Description */}
                    <div className="space-y-2">
                        <Label htmlFor="description">Description *</Label>
                        <Textarea
                            id="description"
                            value={formData.description}
                            onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                            placeholder="Please provide details about the abuse. Include any relevant context, such as how you encountered this content..."
                            rows={4}
                            minLength={20}
                            maxLength={5000}
                            aria-describedby="report-description-help"
                        />
                        <p id="report-description-help" className="text-xs text-muted-foreground">
                            {formData.description.trim().length < 20
                                ? `${20 - formData.description.trim().length} more characters needed`
                                : "Be as specific as possible."}
                        </p>
                    </div>

                    {/* Contact Email */}
                    <div className="space-y-2">
                        <Label htmlFor="contactEmail">Your Email (Optional)</Label>
                        <Input
                            id="contactEmail"
                            type="email"
                            value={formData.contactEmail}
                            onChange={(e) => setFormData({ ...formData, contactEmail: e.target.value })}
                            placeholder="your@email.com"
                            maxLength={254}
                        />
                        <p className="text-xs text-muted-foreground">
                            Provide your email if you&apos;d like to receive updates about your report.
                        </p>
                    </div>

                    {/* Turnstile */}
                    {turnstileRequested && (
                        <Turnstile
                            key={turnstileRenderKey}
                            siteKey={turnstileSiteKey}
                            onVerify={handleTurnstileVerify}
                            onError={() => setTurnstileToken(null)}
                            onExpire={() => setTurnstileToken(null)}
                        />
                    )}

                    {error && (
                        <div role="alert" className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">
                            {error}
                        </div>
                    )}

                    <Button
                        type="submit"
                        className="w-full"
                        size="lg"
                        disabled={isSubmitting || (turnstileRequested && !turnstileToken)}
                    >
                        {isSubmitting ? (
                            <>
                                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                Submitting...
                            </>
                        ) : (
                            <>
                                <Send className="mr-2 h-4 w-4" />
                                Submit Report
                            </>
                        )}
                    </Button>

                    <p className="text-center text-xs text-muted-foreground">
                        By submitting this report, you confirm that the information provided is accurate to the best of
                        your knowledge. Abuse of this system may result in action against your account.
                    </p>
                </form>
            </CardContent>
        </Card>
    )
}
