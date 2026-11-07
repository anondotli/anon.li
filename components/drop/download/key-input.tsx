"use client"

import { Key, Loader2 } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"

import { PageWrapper } from "./page-wrapper"

interface KeyInputViewProps {
    manualKeyInput: string
    setManualKeyInput: (val: string) => void
    manualKeyError: string | null
    handleManualKeySubmit: () => void
    isLoading?: boolean
}

export function KeyInputView({
    manualKeyInput,
    setManualKeyInput,
    manualKeyError,
    handleManualKeySubmit,
    isLoading = false,
}: KeyInputViewProps) {
    // Handle paste of full URL - extract key from fragment
    const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
        const pasted = e.clipboardData.getData("text")
        if (pasted.includes("#")) {
            e.preventDefault()
            const key = pasted.split("#")[1]
            if (key) {
                setManualKeyInput(key)
            }
        }
    }

    return (
        <PageWrapper>
            <div className="w-full max-w-sm duration-500 animate-in slide-in-from-bottom-4">
                <div className="mb-8 text-center">
                    <div className="mx-auto mb-6 flex h-16 w-16 items-center justify-center rounded-2xl bg-amber-500/10">
                        <Key className="h-8 w-8 text-amber-500" />
                    </div>
                    <h1 className="mb-2 font-serif text-2xl font-medium">Enter Decryption Key</h1>
                    <p className="text-muted-foreground">Paste the full share link or the key from after the #</p>
                </div>

                <div className="space-y-4">
                    <Input
                        type="text"
                        value={manualKeyInput}
                        onChange={(e) => setManualKeyInput(e.target.value)}
                        onPaste={handlePaste}
                        onKeyDown={(e) => !isLoading && e.key === "Enter" && handleManualKeySubmit()}
                        placeholder="https://anon.li/d/...#key or key"
                        aria-label="Share link or decryption key"
                        aria-invalid={Boolean(manualKeyError)}
                        aria-describedby={manualKeyError ? "drop-key-error" : undefined}
                        className="h-12 text-center font-mono text-sm"
                        disabled={isLoading}
                    />
                    <p className="text-center text-xs leading-relaxed text-muted-foreground">
                        Passwords only work on password-protected drops. For link-only drops, use the full URL or the
                        43-character key after <span className="font-mono">#</span>.
                    </p>
                    {manualKeyError && (
                        <p id="drop-key-error" role="alert" className="text-center text-sm text-destructive">
                            {manualKeyError}
                        </p>
                    )}
                    <Button className="h-12 w-full rounded-full" onClick={handleManualKeySubmit} disabled={isLoading}>
                        {isLoading ? (
                            <>
                                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                Decrypting...
                            </>
                        ) : (
                            "Decrypt Files"
                        )}
                    </Button>
                </div>
            </div>
        </PageWrapper>
    )
}
