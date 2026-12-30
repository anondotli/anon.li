"use client"

import {
    Shield,
    ShieldCheck,
    ShieldOff,
    Copy,
    Check,
    AlertTriangle,
    Loader2,
    Key,
    Smartphone,
    QrCode,
    ArrowRight,
} from "lucide-react"
import Image from "next/image"
import { useState, useEffect, useTransition, useCallback, useRef } from "react"
import { toast } from "sonner"

import {
    initiateTwoFactorSetup,
    verifyAndEnableTwoFactor,
    getTwoFactorStatus,
    disableTwoFactor,
    regenerateBackupCodes,
} from "@/actions/two-factor"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { InputOTP, InputOTPGroup, InputOTPSeparator, InputOTPSlot } from "@/components/ui/input-otp"
import { Label } from "@/components/ui/label"
import { useClipboard } from "@/hooks/use-clipboard"
import { useDelayedCallback } from "@/hooks/use-delayed-callback"
import { cn } from "@/lib/utils"
import { broadcastVaultMessage } from "@/lib/vault/sync"

/** Shown when an action call itself fails. Uncaught, it would replace the page and everything typed on it. */
const CONNECTION_ERROR = "Couldn't reach the server. Please try again."

type SetupStep = "qr" | "backup" | "verify"

const STEPS: { key: SetupStep; label: string }[] = [
    { key: "qr", label: "Scan" },
    { key: "backup", label: "Backup" },
    { key: "verify", label: "Verify" },
]

function StepIndicator({ current }: { current: SetupStep }) {
    const currentIdx = STEPS.findIndex((s) => s.key === current)
    return (
        <div className="flex items-center justify-center gap-1.5">
            {STEPS.map((step, i) => (
                <div key={step.key} className="flex items-center gap-1.5">
                    <div
                        className={cn(
                            "flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-medium transition-all duration-300",
                            i < currentIdx && "bg-foreground text-background",
                            i === currentIdx && "bg-foreground text-background ring-4 ring-foreground/10",
                            i > currentIdx && "bg-muted text-muted-foreground",
                        )}
                    >
                        {i < currentIdx ? <Check className="h-3 w-3" /> : i + 1}
                    </div>
                    {i < STEPS.length - 1 && (
                        <div
                            className={cn(
                                "h-px w-8 transition-colors duration-300",
                                i < currentIdx ? "bg-foreground" : "bg-border",
                            )}
                        />
                    )}
                </div>
            ))}
        </div>
    )
}

export function TwoFactorSettings() {
    const [isPending, startTransition] = useTransition()
    const [isEnabled, setIsEnabled] = useState<boolean | null>(null)
    const [statusError, setStatusError] = useState(false)
    const [showSetupDialog, setShowSetupDialog] = useState(false)
    const [showDisableDialog, setShowDisableDialog] = useState(false)
    const [showBackupCodesDialog, setShowBackupCodesDialog] = useState(false)

    const [qrCode, setQrCode] = useState<string>("")
    const [secret, setSecret] = useState<string>("")
    const [backupCodes, setBackupCodes] = useState<string[]>([])
    const [verificationCode, setVerificationCode] = useState("")
    const [disableCode, setDisableCode] = useState("")
    const [regenerateCode, setRegenerateCode] = useState("")
    const [setupStep, setSetupStep] = useState<SetupStep>("qr")
    const { copied: copiedSecret, copy: copySecretToClipboard } = useClipboard()
    const { copied: copiedBackup, copy: copyBackupToClipboard } = useClipboard()
    const otpRef = useRef<HTMLInputElement>(null)
    const { schedule: scheduleOtpFocus, cancel: cancelOtpFocus } = useDelayedCallback(
        () => otpRef.current?.focus(),
        100,
    )

    const loadStatus = useCallback(() => {
        startTransition(async () => {
            try {
                const result = await getTwoFactorStatus()
                if (result.success) {
                    setIsEnabled(result.enabled ?? false)
                    return
                }
            } catch {
                // Fall through to the error state below.
            }
            setStatusError(true)
        })
    }, [])

    useEffect(() => {
        loadStatus()
    }, [loadStatus])

    // Auto-focus OTP input when reaching verify step
    useEffect(() => {
        if (setupStep === "verify") {
            scheduleOtpFocus()
        }
        return cancelOtpFocus
    }, [setupStep, scheduleOtpFocus, cancelOtpFocus])

    const handleStartSetup = () => {
        startTransition(async () => {
            try {
                const result = await initiateTwoFactorSetup()
                if (result.error) {
                    toast.error(result.error)
                } else if (result.success) {
                    setQrCode(result.qrCodeDataUrl || "")
                    setSecret(result.secret || "")
                    setBackupCodes(result.backupCodes || [])
                    setSetupStep("qr")
                    setShowSetupDialog(true)
                }
            } catch {
                toast.error(CONNECTION_ERROR)
            }
        })
    }

    const handleVerify = (code?: string) => {
        const codeToVerify = code || verificationCode
        if (codeToVerify.length !== 6) return
        startTransition(async () => {
            try {
                const result = await verifyAndEnableTwoFactor(codeToVerify)
                if (result.error) {
                    toast.error(result.error)
                    setVerificationCode("")
                    scheduleOtpFocus()
                } else if (result.success) {
                    toast.success("Two-factor authentication enabled!")
                    setShowSetupDialog(false)
                    setIsEnabled(true)
                    resetSetupState()
                }
            } catch {
                toast.error(CONNECTION_ERROR)
            }
        })
    }

    const handleDisable = () => {
        startTransition(async () => {
            let result: Awaited<ReturnType<typeof disableTwoFactor>>
            try {
                result = await disableTwoFactor(disableCode)
            } catch {
                toast.error(CONNECTION_ERROR)
                return
            }
            if (result.error) {
                toast.error(result.error)
            } else if (result.success) {
                // Disabling 2FA revokes every session (incl. this one), so send
                // the user — and any other open tabs — back to sign in.
                toast.success("Two-factor authentication disabled. Please sign in again.")
                setShowDisableDialog(false)
                setIsEnabled(false)
                setDisableCode("")
                try {
                    broadcastVaultMessage({ type: "SIGN_OUT", timestamp: Date.now(), source: "two-factor-disable" })
                } catch {
                    // Cross-tab sync unavailable; other tabs find out on their next request.
                }
                window.location.replace("/login")
            }
        })
    }

    const handleRegenerateBackupCodes = () => {
        startTransition(async () => {
            try {
                const result = await regenerateBackupCodes(regenerateCode)
                if (result.error) {
                    toast.error(result.error)
                } else if (result.success) {
                    setBackupCodes(result.backupCodes || [])
                    setRegenerateCode("")
                    toast.success("Backup codes regenerated")
                }
            } catch {
                toast.error(CONNECTION_ERROR)
            }
        })
    }

    const resetSetupState = () => {
        setQrCode("")
        setSecret("")
        setBackupCodes([])
        setVerificationCode("")
        setSetupStep("qr")
    }

    const copySecret = async () => {
        if (await copySecretToClipboard(secret)) {
            toast.success("Secret copied")
        }
    }

    const copyBackupCodes = async () => {
        if (await copyBackupToClipboard(backupCodes.join("\n"))) {
            toast.success("Backup codes copied")
        }
    }

    if (isEnabled === null) {
        return (
            <Card className="overflow-hidden rounded-3xl border-border/40 shadow-sm">
                <CardHeader className="p-6 pb-4 sm:p-8 sm:pb-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-3">
                            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10">
                                <Shield className="h-5 w-5 text-primary" />
                            </div>
                            <div>
                                <CardTitle className="text-lg font-medium">Two-Factor Authentication</CardTitle>
                                <CardDescription className="text-sm">Secure your account with TOTP</CardDescription>
                            </div>
                        </div>
                    </div>
                </CardHeader>
                <CardContent className="p-6 pt-0 sm:p-8 sm:pt-0">
                    {statusError && !isPending ? (
                        <div role="alert" className="flex flex-col items-center gap-3 py-6 text-center">
                            <p className="text-sm text-muted-foreground">Couldn&apos;t load your two-factor status.</p>
                            <Button
                                size="sm"
                                variant="outline"
                                onClick={() => {
                                    setStatusError(false)
                                    loadStatus()
                                }}
                            >
                                Try again
                            </Button>
                        </div>
                    ) : (
                        <div className="flex items-center justify-center py-8">
                            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
                        </div>
                    )}
                </CardContent>
            </Card>
        )
    }

    return (
        <>
            <Card id="two-factor" className="scroll-mt-24 overflow-hidden rounded-3xl border-border/40 shadow-sm">
                <CardHeader className="p-6 pb-4 sm:p-8 sm:pb-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-3">
                            <div
                                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${isEnabled ? "bg-green-500/10" : "bg-muted"}`}
                            >
                                {isEnabled ? (
                                    <ShieldCheck className="h-5 w-5 text-green-600" />
                                ) : (
                                    <Shield className="h-5 w-5 text-muted-foreground" />
                                )}
                            </div>
                            <div>
                                <CardTitle className="text-lg font-medium">Two-Factor Authentication</CardTitle>
                                <CardDescription className="text-sm">
                                    Add an extra layer of security to your account
                                </CardDescription>
                            </div>
                        </div>
                        <Badge
                            variant={isEnabled ? "default" : "secondary"}
                            className={
                                isEnabled
                                    ? "border-green-500/20 bg-green-500/10 text-success hover:bg-green-500/20"
                                    : ""
                            }
                        >
                            {isEnabled ? "Enabled" : "Disabled"}
                        </Badge>
                    </div>
                </CardHeader>
                <CardContent className="space-y-4 p-6 pt-0 sm:p-8 sm:pt-0">
                    {isEnabled ? (
                        <div className="space-y-4 rounded-xl bg-muted/50 p-4">
                            <div className="flex items-start gap-3">
                                <Smartphone className="mt-0.5 h-5 w-5 text-muted-foreground" />
                                <div className="flex-1 space-y-1">
                                    <p className="text-sm font-medium">Authenticator App</p>
                                    <p className="text-xs text-muted-foreground">
                                        Your account is protected with time-based one-time passwords
                                    </p>
                                </div>
                            </div>
                            <div className="flex flex-col gap-2 sm:flex-row">
                                <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() => setShowBackupCodesDialog(true)}
                                    className="flex-1 sm:flex-none"
                                >
                                    <Key className="mr-2 h-4 w-4" />
                                    New backup codes
                                </Button>
                                <Button
                                    size="sm"
                                    variant="ghost"
                                    onClick={() => setShowDisableDialog(true)}
                                    className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                                >
                                    <ShieldOff className="mr-2 h-4 w-4" />
                                    Disable
                                </Button>
                            </div>
                        </div>
                    ) : (
                        <div className="space-y-4 rounded-xl border border-dashed border-border/60 p-6 text-center">
                            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-muted">
                                <ShieldOff className="h-6 w-6 text-muted-foreground" />
                            </div>
                            <div className="space-y-1">
                                <p className="text-sm font-medium">Not Enabled</p>
                                <p className="mx-auto max-w-xs text-xs text-muted-foreground">
                                    Protect your account with time-based one-time passwords using an authenticator app
                                    like Google Authenticator or Authy.
                                </p>
                            </div>
                            <Button onClick={handleStartSetup} disabled={isPending} size="sm">
                                {isPending ? (
                                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                ) : (
                                    <Shield className="mr-2 h-4 w-4" />
                                )}
                                Enable 2FA
                            </Button>
                        </div>
                    )}
                </CardContent>
            </Card>

            {/* Setup Dialog */}
            <Dialog
                open={showSetupDialog}
                onOpenChange={(open) => {
                    if (!open) resetSetupState()
                    setShowSetupDialog(open)
                }}
            >
                <DialogContent className="max-h-[calc(100dvh-2rem)] gap-0 overflow-y-auto p-0 sm:max-w-[480px]">
                    {/* Header with step indicator */}
                    <div className="space-y-5 p-6 pb-0">
                        <DialogHeader className="space-y-1.5">
                            <DialogTitle className="font-serif text-xl font-medium tracking-tight">
                                Set up two-factor authentication
                            </DialogTitle>
                            <DialogDescription className="text-sm">
                                {setupStep === "qr" && "Scan the QR code with your authenticator app."}
                                {setupStep === "backup" && "Store these recovery codes somewhere safe."}
                                {setupStep === "verify" && "Enter the code from your authenticator to finish."}
                            </DialogDescription>
                        </DialogHeader>
                        <StepIndicator current={setupStep} />
                    </div>

                    {/* Step content */}
                    <div className="p-6">
                        {setupStep === "qr" && (
                            <div className="space-y-5">
                                <div className="flex justify-center">
                                    <div className="rounded-2xl bg-white p-3 shadow-sm ring-1 ring-black/5">
                                        {qrCode && (
                                            <Image
                                                src={qrCode}
                                                alt="2FA QR Code"
                                                width={200}
                                                height={200}
                                                className="h-[200px] w-[200px]"
                                                unoptimized
                                            />
                                        )}
                                    </div>
                                </div>
                                <div className="space-y-2">
                                    <p className="text-xs text-muted-foreground">
                                        Can&apos;t scan? Enter this code manually:
                                    </p>
                                    <div className="flex gap-2">
                                        <div className="flex-1 rounded-lg bg-muted/60 px-3 py-2 font-mono text-xs leading-relaxed break-all select-all">
                                            {secret}
                                        </div>
                                        <Button
                                            variant="outline"
                                            size="icon"
                                            aria-label="Copy secret key"
                                            onClick={copySecret}
                                            className="h-9 w-9 shrink-0"
                                        >
                                            {copiedSecret ? (
                                                <Check className="h-3.5 w-3.5" />
                                            ) : (
                                                <Copy className="h-3.5 w-3.5" />
                                            )}
                                        </Button>
                                    </div>
                                </div>
                                <Button onClick={() => setSetupStep("backup")} className="w-full">
                                    Continue
                                    <ArrowRight className="ml-2 h-4 w-4" />
                                </Button>
                            </div>
                        )}

                        {setupStep === "backup" && (
                            <div className="space-y-5">
                                <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/20 bg-amber-500/10 p-3">
                                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                                    <div className="space-y-1">
                                        <p className="text-sm font-medium text-amber-800 dark:text-amber-300">
                                            Save these codes now.
                                        </p>
                                        <p className="text-xs text-amber-700 dark:text-amber-400/80">
                                            Each code can be used once to log in if you lose access to your
                                            authenticator app. They are stored encrypted and cannot be recovered.
                                        </p>
                                    </div>
                                </div>
                                <div className="overflow-hidden rounded-xl border border-border/60">
                                    <div className="grid grid-cols-2 divide-x divide-border/60">
                                        {backupCodes.map((code, i) => (
                                            <div
                                                key={i}
                                                className={cn(
                                                    "flex items-center gap-2.5 px-3.5 py-2.5",
                                                    i < backupCodes.length - 2 && "border-b border-border/60",
                                                    i === backupCodes.length - 2 &&
                                                        (backupCodes.length % 2 === 0
                                                            ? "border-b-0"
                                                            : "border-b border-border/60"),
                                                )}
                                            >
                                                <span className="w-3 text-right text-[10px] font-medium text-muted-foreground tabular-nums">
                                                    {i + 1}
                                                </span>
                                                <span className="font-mono text-sm tracking-wide">{code}</span>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                                <Button variant="outline" onClick={copyBackupCodes} className="w-full" size="sm">
                                    {copiedBackup ? (
                                        <Check className="mr-2 h-3.5 w-3.5" />
                                    ) : (
                                        <Copy className="mr-2 h-3.5 w-3.5" />
                                    )}
                                    Copy all codes
                                </Button>
                                <Button onClick={() => setSetupStep("verify")} className="w-full">
                                    I&apos;ve saved my codes
                                    <ArrowRight className="ml-2 h-4 w-4" />
                                </Button>
                            </div>
                        )}

                        {setupStep === "verify" && (
                            <div className="space-y-6">
                                <div className="flex flex-col items-center gap-4">
                                    <div className="flex h-12 w-12 items-center justify-center rounded-full bg-muted">
                                        <QrCode className="h-5 w-5 text-muted-foreground" />
                                    </div>
                                    <p className="text-center text-sm text-muted-foreground">
                                        Enter the 6-digit code from your authenticator app
                                    </p>
                                    <InputOTP
                                        ref={otpRef}
                                        maxLength={6}
                                        value={verificationCode}
                                        onChange={(value) => {
                                            setVerificationCode(value)
                                            if (value.length === 6) handleVerify(value)
                                        }}
                                        disabled={isPending}
                                        autoFocus
                                        aria-label="6-digit authentication code"
                                    >
                                        <InputOTPGroup>
                                            <InputOTPSlot index={0} className="h-11 w-11 text-lg" />
                                            <InputOTPSlot index={1} className="h-11 w-11 text-lg" />
                                            <InputOTPSlot index={2} className="h-11 w-11 text-lg" />
                                        </InputOTPGroup>
                                        <InputOTPSeparator />
                                        <InputOTPGroup>
                                            <InputOTPSlot index={3} className="h-11 w-11 text-lg" />
                                            <InputOTPSlot index={4} className="h-11 w-11 text-lg" />
                                            <InputOTPSlot index={5} className="h-11 w-11 text-lg" />
                                        </InputOTPGroup>
                                    </InputOTP>
                                </div>
                                <Button
                                    onClick={() => handleVerify()}
                                    disabled={verificationCode.length !== 6 || isPending}
                                    className="w-full"
                                >
                                    {isPending ? (
                                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                    ) : (
                                        <ShieldCheck className="mr-2 h-4 w-4" />
                                    )}
                                    Enable two-factor authentication
                                </Button>
                            </div>
                        )}
                    </div>
                </DialogContent>
            </Dialog>

            {/* Disable Dialog */}
            <Dialog
                open={showDisableDialog}
                onOpenChange={(open) => {
                    if (!open) setDisableCode("")
                    setShowDisableDialog(open)
                }}
            >
                <DialogContent className="sm:max-w-md">
                    <DialogHeader>
                        <DialogTitle className="flex items-center gap-2">
                            <ShieldOff className="h-5 w-5 text-destructive" />
                            Disable Two-Factor Authentication
                        </DialogTitle>
                        <DialogDescription>
                            Enter a code from your authenticator app or a backup code to disable 2FA.
                        </DialogDescription>
                    </DialogHeader>
                    <div className="space-y-2">
                        <Label htmlFor="disable-code">Verification Code</Label>
                        <Input
                            id="disable-code"
                            placeholder="000000 or XXXXX-XXXXXXXXXXX"
                            value={disableCode}
                            onChange={(e) => setDisableCode(e.target.value)}
                            className="font-mono"
                        />
                    </div>
                    <div className="flex justify-end gap-2 pt-2">
                        <Button
                            variant="outline"
                            onClick={() => {
                                setDisableCode("")
                                setShowDisableDialog(false)
                            }}
                        >
                            Cancel
                        </Button>
                        <Button variant="destructive" onClick={handleDisable} disabled={!disableCode || isPending}>
                            {isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                            Disable 2FA
                        </Button>
                    </div>
                </DialogContent>
            </Dialog>

            {/* Backup Codes Dialog */}
            <Dialog
                open={showBackupCodesDialog}
                onOpenChange={(open) => {
                    // Don't keep freshly regenerated backup codes in memory/the DOM
                    // after the dialog is dismissed.
                    if (!open) {
                        setBackupCodes([])
                        setRegenerateCode("")
                    }
                    setShowBackupCodesDialog(open)
                }}
            >
                <DialogContent className="sm:max-w-md">
                    <DialogHeader>
                        <DialogTitle className="flex items-center gap-2">
                            <Key className="h-5 w-5" />
                            Backup Codes
                        </DialogTitle>
                        <DialogDescription>
                            Enter a code from your authenticator to create a new set. Your current backup codes will
                            stop working.
                        </DialogDescription>
                    </DialogHeader>
                    {backupCodes.length > 0 ? (
                        <div className="space-y-4">
                            <div className="overflow-hidden rounded-xl border border-border/60">
                                <div className="grid grid-cols-2 divide-x divide-border/60">
                                    {backupCodes.map((code, i) => (
                                        <div
                                            key={i}
                                            className={cn(
                                                "flex items-center gap-2.5 px-3.5 py-2.5",
                                                i < backupCodes.length - 2 && "border-b border-border/60",
                                            )}
                                        >
                                            <span className="w-3 text-right text-[10px] font-medium text-muted-foreground tabular-nums">
                                                {i + 1}
                                            </span>
                                            <span className="font-mono text-sm tracking-wide">{code}</span>
                                        </div>
                                    ))}
                                </div>
                            </div>
                            <Button variant="outline" onClick={copyBackupCodes} className="w-full" size="sm">
                                {copiedBackup ? (
                                    <Check className="mr-2 h-3.5 w-3.5" />
                                ) : (
                                    <Copy className="mr-2 h-3.5 w-3.5" />
                                )}
                                Copy all codes
                            </Button>
                        </div>
                    ) : (
                        <div className="space-y-4">
                            <div className="space-y-2">
                                <Label htmlFor="regenerate-code">Verification Code</Label>
                                <Input
                                    id="regenerate-code"
                                    placeholder="000000"
                                    value={regenerateCode}
                                    onChange={(e) => setRegenerateCode(e.target.value)}
                                    className="font-mono"
                                />
                            </div>
                            <Button
                                onClick={handleRegenerateBackupCodes}
                                disabled={!regenerateCode || isPending}
                                className="w-full"
                            >
                                {isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                                Generate New Backup Codes
                            </Button>
                        </div>
                    )}
                </DialogContent>
            </Dialog>
        </>
    )
}
