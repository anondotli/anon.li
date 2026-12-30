"use client"

import { Shield, ShieldAlert, ShieldCheck, KeyRound } from "lucide-react"
import { isRedirectError } from "next/dist/client/components/redirect-error"
import { useState, useRef, useEffect } from "react"
import { toast } from "sonner"

import { verifyTwoFactorLogin } from "@/actions/two-factor"
import { Icons } from "@/components/shared/icons"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { InputOTP, InputOTPGroup, InputOTPSeparator, InputOTPSlot } from "@/components/ui/input-otp"
import { useDelayedCallback } from "@/hooks/use-delayed-callback"
import { cn } from "@/lib/utils"

type VerifyStatus = "idle" | "verifying" | "error" | "success"
type InputMode = "totp" | "backup"

export function TwoFactorVerifyForm({ callbackUrl }: { callbackUrl?: string }) {
    const [code, setCode] = useState("")
    const [backupCode, setBackupCode] = useState("")
    const [inputMode, setInputMode] = useState<InputMode>("totp")
    const [status, setStatus] = useState<VerifyStatus>("idle")
    const inputRef = useRef<HTMLInputElement>(null)
    const backupInputRef = useRef<HTMLInputElement>(null)
    const { schedule: scheduleErrorReset } = useDelayedCallback(() => {
        if (inputMode === "totp") {
            setCode("")
            inputRef.current?.focus()
        } else {
            setBackupCode("")
            backupInputRef.current?.focus()
        }
        setStatus("idle")
    }, 600)

    // Auto-focus input on mount and when switching modes
    useEffect(() => {
        if (inputMode === "totp") {
            inputRef.current?.focus()
        } else {
            backupInputRef.current?.focus()
        }
    }, [inputMode])

    const showError = (message: string) => {
        setStatus("error")
        toast.error(message)
        scheduleErrorReset()
    }

    const verifyCode = async (codeToVerify: string) => {
        setStatus("verifying")

        let result: Awaited<ReturnType<typeof verifyTwoFactorLogin>>
        try {
            result = await verifyTwoFactorLogin(codeToVerify, inputMode, callbackUrl)
        } catch (error) {
            // Success: the action redirects, which Next.js reports by rejecting
            // this promise while the router navigates to the destination.
            if (isRedirectError(error)) {
                setStatus("success")
                toast.success("Verification successful")
                return
            }
            // Network failure / server action crash: reset instead of leaving the
            // form stuck on "Verifying...".
            showError("Verification failed. Please try again.")
            return
        }
        showError(result.error)
    }

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault()

        if (inputMode === "totp") {
            if (code.length < 6) {
                toast.error("Please enter a valid 6-digit code")
                return
            }
            void verifyCode(code)
        } else {
            const sanitized = backupCode.replace(/\s/g, "")
            if (!/^[A-Za-z0-9]{5}-[A-Za-z0-9]{11}$/.test(sanitized)) {
                toast.error("Invalid backup code format")
                return
            }
            void verifyCode(sanitized)
        }
    }

    const handleBackupCodeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        if (status === "verifying" || status === "error") return
        const value = e.target.value.replace(/[^A-Za-z0-9-]/g, "").slice(0, 17)
        setBackupCode(value)
    }

    const toggleInputMode = () => {
        setInputMode((prev) => (prev === "totp" ? "backup" : "totp"))
        setCode("")
        setBackupCode("")
        setStatus("idle")
    }

    const handleCodeChange = (value: string) => {
        // Don't allow changes while verifying or in error state
        if (status === "verifying" || status === "error") return

        setCode(value)

        // Auto-submit when 6 digits are entered
        if (value.length === 6) {
            void verifyCode(value)
        }
    }

    const getStatusIcon = () => {
        switch (status) {
            case "verifying":
                return <Icons.spinner className="h-6 w-6 animate-spin text-primary" />
            case "error":
                return <ShieldAlert className="h-6 w-6 text-destructive" />
            case "success":
                return <ShieldCheck className="h-6 w-6 text-green-500" />
            default:
                return inputMode === "backup" ? (
                    <KeyRound className="h-6 w-6 text-primary" />
                ) : (
                    <Shield className="h-6 w-6 text-primary" />
                )
        }
    }

    const getStatusStyles = () => {
        switch (status) {
            case "error":
                return "bg-destructive/10 ring-2 ring-destructive/20"
            case "success":
                return "bg-green-500/10 ring-2 ring-green-500/20"
            case "verifying":
                return "bg-primary/10 ring-2 ring-primary/20"
            default:
                return "bg-primary/10"
        }
    }

    const isDisabled = status === "verifying" || status === "success"

    return (
        <form onSubmit={handleSubmit} className="grid gap-6">
            <div className="flex justify-center">
                <div
                    className={cn(
                        "mx-auto flex h-14 w-14 items-center justify-center rounded-full transition-all duration-300",
                        getStatusStyles(),
                    )}
                >
                    {getStatusIcon()}
                </div>
            </div>
            <div className="space-y-4">
                <div className="flex justify-center">
                    {inputMode === "totp" ? (
                        <InputOTP
                            ref={inputRef}
                            maxLength={6}
                            value={code}
                            onChange={handleCodeChange}
                            disabled={isDisabled}
                            autoFocus
                            aria-label="6-digit authentication code"
                            className={cn(status === "error" && "animate-shake")}
                        >
                            <InputOTPGroup>
                                <InputOTPSlot
                                    index={0}
                                    className={cn(
                                        "transition-colors duration-200",
                                        status === "error" && "border-destructive text-destructive",
                                        status === "success" && "border-success text-success",
                                    )}
                                />
                                <InputOTPSlot
                                    index={1}
                                    className={cn(
                                        "transition-colors duration-200",
                                        status === "error" && "border-destructive text-destructive",
                                        status === "success" && "border-success text-success",
                                    )}
                                />
                                <InputOTPSlot
                                    index={2}
                                    className={cn(
                                        "transition-colors duration-200",
                                        status === "error" && "border-destructive text-destructive",
                                        status === "success" && "border-success text-success",
                                    )}
                                />
                            </InputOTPGroup>
                            <InputOTPSeparator />
                            <InputOTPGroup>
                                <InputOTPSlot
                                    index={3}
                                    className={cn(
                                        "transition-colors duration-200",
                                        status === "error" && "border-destructive text-destructive",
                                        status === "success" && "border-success text-success",
                                    )}
                                />
                                <InputOTPSlot
                                    index={4}
                                    className={cn(
                                        "transition-colors duration-200",
                                        status === "error" && "border-destructive text-destructive",
                                        status === "success" && "border-success text-success",
                                    )}
                                />
                                <InputOTPSlot
                                    index={5}
                                    className={cn(
                                        "transition-colors duration-200",
                                        status === "error" && "border-destructive text-destructive",
                                        status === "success" && "border-success text-success",
                                    )}
                                />
                            </InputOTPGroup>
                        </InputOTP>
                    ) : (
                        <Input
                            ref={backupInputRef}
                            type="text"
                            value={backupCode}
                            onChange={handleBackupCodeChange}
                            disabled={isDisabled}
                            placeholder="XXXXX-XXXXXXXXXXX"
                            aria-label="Backup code"
                            maxLength={17}
                            autoFocus
                            className={cn(
                                "max-w-[220px] text-center font-mono text-lg tracking-widest",
                                status === "error" && "animate-shake border-destructive text-destructive",
                                status === "success" && "border-success text-success",
                            )}
                        />
                    )}
                </div>
                <p
                    className={cn(
                        "text-center text-xs transition-colors duration-200",
                        status === "error" ? "text-destructive" : "text-muted-foreground",
                    )}
                >
                    {status === "error"
                        ? "Invalid code. Please try again."
                        : status === "verifying"
                          ? "Verifying..."
                          : status === "success"
                            ? "Success! Redirecting..."
                            : inputMode === "totp"
                              ? "Enter the 6-digit code from your authenticator app"
                              : "Enter your backup code (XXXXX-XXXXXXXXXXX)"}
                </p>
            </div>
            <Button
                disabled={isDisabled || (inputMode === "totp" ? code.length < 6 : backupCode.length < 17)}
                className={cn(
                    "h-11 transition-all duration-200",
                    status === "success" && "bg-green-500 hover:bg-green-500",
                )}
            >
                {status === "verifying" ? (
                    <Icons.spinner className="mr-2 h-4 w-4 animate-spin" />
                ) : status === "success" ? (
                    <ShieldCheck className="mr-2 h-4 w-4" />
                ) : inputMode === "backup" ? (
                    <KeyRound className="mr-2 h-4 w-4" />
                ) : (
                    <Shield className="mr-2 h-4 w-4" />
                )}
                {status === "success" ? "Verified" : "Verify"}
            </Button>
            <button
                type="button"
                onClick={toggleInputMode}
                disabled={isDisabled}
                className="text-center text-xs text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline disabled:opacity-50"
            >
                {inputMode === "totp" ? "Use backup code instead" : "Use authenticator app"}
            </button>
        </form>
    )
}
