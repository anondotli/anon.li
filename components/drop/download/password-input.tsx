"use client"

import { Lock, Loader2 } from "lucide-react"

import { SlowKeyNotice } from "@/components/shared/slow-key-notice"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"

import { PageWrapper } from "./page-wrapper"

interface PasswordInputViewProps {
    passwordInput: string
    setPasswordInput: (val: string) => void
    passwordError: string | null
    handlePasswordSubmit: () => void
    isLoading?: boolean
}

export function PasswordInputView({
    passwordInput,
    setPasswordInput,
    passwordError,
    handlePasswordSubmit,
    isLoading = false,
}: PasswordInputViewProps) {
    return (
        <PageWrapper>
            <div className="w-full max-w-sm duration-500 animate-in slide-in-from-bottom-4">
                <div className="mb-8 text-center">
                    <div className="mx-auto mb-6 flex h-16 w-16 items-center justify-center rounded-2xl bg-amber-500/10">
                        <Lock className="h-8 w-8 text-amber-500" />
                    </div>
                    <h1 className="mb-2 font-serif text-2xl font-medium">Password Protected</h1>
                    <p className="text-muted-foreground">Enter the password to access these files</p>
                </div>

                <div className="space-y-4">
                    <Input
                        type="password"
                        value={passwordInput}
                        onChange={(e) => setPasswordInput(e.target.value)}
                        onKeyDown={(e) => !isLoading && e.key === "Enter" && handlePasswordSubmit()}
                        placeholder="Enter password..."
                        aria-label="Drop password"
                        aria-invalid={Boolean(passwordError)}
                        aria-describedby={passwordError ? "drop-password-error" : undefined}
                        className="h-12 text-center font-mono text-sm"
                        autoFocus
                        disabled={isLoading}
                    />
                    {passwordError && (
                        <p id="drop-password-error" role="alert" className="text-center text-sm text-destructive">
                            {passwordError}
                        </p>
                    )}
                    <SlowKeyNotice active={isLoading} />
                    <Button className="h-12 w-full rounded-full" onClick={handlePasswordSubmit} disabled={isLoading}>
                        {isLoading ? (
                            <>
                                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                Unlocking...
                            </>
                        ) : (
                            "Unlock Files"
                        )}
                    </Button>
                </div>
            </div>
        </PageWrapper>
    )
}
