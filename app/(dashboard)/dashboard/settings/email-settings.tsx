"use client"

import { Loader2, MailCheck } from "lucide-react"
import * as React from "react"

import { requestEmailChangeAction } from "@/actions/account-email"
import { Button } from "@/components/ui/button"
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { signOutWithVaultCleanup } from "@/lib/vault/api.client"
import { isVaultSessionFresh, SESSION_NOT_FRESH_ERROR_CODE } from "@/lib/vault/session-freshness"

export interface EmailSettingsProps {
    email: string
    emailVerified: boolean
    /** When the current session was created (ISO); a stale one must sign in again first. */
    sessionCreatedAt: string | null
    /** Whether a personal forwarding recipient is the account email (offers to move it along). */
    accountEmailIsRecipient: boolean
}

type DialogStep = { kind: "form" } | { kind: "sent"; currentEmail: string; newEmail: string } | { kind: "reauth" }

export function EmailSettings({ email, emailVerified, sessionCreatedAt, accountEmailIsRecipient }: EmailSettingsProps) {
    const [open, setOpen] = React.useState(false)
    const [step, setStep] = React.useState<DialogStep>({ kind: "form" })
    const [newEmail, setNewEmail] = React.useState("")
    const [moveForwarding, setMoveForwarding] = React.useState(true)
    const [error, setError] = React.useState<string | null>(null)
    const [submitting, setSubmitting] = React.useState(false)

    const openDialog = () => {
        setNewEmail("")
        setMoveForwarding(true)
        setError(null)
        // The server is authoritative on freshness; this only spares the user
        // a form it would reject.
        setStep(sessionCreatedAt && !isVaultSessionFresh(sessionCreatedAt) ? { kind: "reauth" } : { kind: "form" })
        setOpen(true)
    }

    const onSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
        event.preventDefault()
        setError(null)
        setSubmitting(true)
        try {
            const result = await requestEmailChangeAction({
                newEmail,
                moveForwarding: accountEmailIsRecipient && moveForwarding,
            })
            if (result.code === SESSION_NOT_FRESH_ERROR_CODE) {
                setStep({ kind: "reauth" })
            } else if (result.error || !result.data) {
                setError(result.error ?? "Something went wrong. Please try again.")
            } else {
                setStep({
                    kind: "sent",
                    currentEmail: result.data.confirmationSentTo,
                    newEmail: newEmail.trim().toLowerCase(),
                })
            }
        } catch {
            setError("Something went wrong. Please try again.")
        } finally {
            setSubmitting(false)
        }
    }

    return (
        <div className="space-y-2">
            <Label htmlFor="account-email" className="text-sm font-medium">
                Email Address
            </Label>
            <div className="relative">
                <Input
                    id="account-email"
                    value={email}
                    readOnly
                    aria-describedby="account-email-help"
                    className="h-12 rounded-xl border-border/40 bg-secondary/50 pr-28"
                />
                <div className="absolute top-1/2 right-2 -translate-y-1/2">
                    <Button
                        type="button"
                        variant="outline"
                        className="h-8 rounded-full px-5 text-xs"
                        onClick={openDialog}
                        disabled={!emailVerified}
                    >
                        Change
                    </Button>
                </div>
            </div>
            <p id="account-email-help" className="text-[0.8rem] font-light text-muted-foreground">
                {emailVerified
                    ? "Used to sign in and for account emails."
                    : "Verify this address before changing it: use the link in the verification email we sent you."}
            </p>

            <Dialog open={open} onOpenChange={(next) => !submitting && setOpen(next)}>
                <DialogContent className="sm:max-w-md">
                    {step.kind === "form" && (
                        <form onSubmit={onSubmit} className="grid gap-4">
                            <DialogHeader>
                                <DialogTitle>Change email address</DialogTitle>
                                <DialogDescription>
                                    We&apos;ll send a confirmation link to <strong>{email}</strong>. After you approve
                                    it, we&apos;ll email your new address a link to finish.
                                </DialogDescription>
                            </DialogHeader>
                            <div className="grid gap-2">
                                <Label htmlFor="new-account-email">New email address</Label>
                                <Input
                                    id="new-account-email"
                                    type="email"
                                    value={newEmail}
                                    onChange={(event) => setNewEmail(event.target.value)}
                                    autoComplete="email"
                                    maxLength={254}
                                    required
                                    autoFocus
                                    disabled={submitting}
                                    aria-invalid={error ? true : undefined}
                                    aria-describedby={error ? "new-account-email-error" : undefined}
                                    className="h-11"
                                />
                                {error && (
                                    <p
                                        id="new-account-email-error"
                                        role="alert"
                                        className="text-[0.8rem] text-destructive"
                                    >
                                        {error}
                                    </p>
                                )}
                            </div>
                            {accountEmailIsRecipient && (
                                <div className="flex items-start justify-between gap-4 rounded-xl border border-border/60 p-4">
                                    <div className="grid gap-1">
                                        <Label htmlFor="move-forwarding">Forward my aliases to the new address</Label>
                                        <p id="move-forwarding-help" className="text-[0.8rem] text-muted-foreground">
                                            Aliases that forward to {email} will forward to the new address once the
                                            change is complete.
                                        </p>
                                    </div>
                                    <Switch
                                        id="move-forwarding"
                                        checked={moveForwarding}
                                        onCheckedChange={setMoveForwarding}
                                        disabled={submitting}
                                        aria-describedby="move-forwarding-help"
                                    />
                                </div>
                            )}
                            <DialogFooter>
                                <Button
                                    type="button"
                                    variant="outline"
                                    onClick={() => setOpen(false)}
                                    disabled={submitting}
                                >
                                    Cancel
                                </Button>
                                <Button type="submit" disabled={submitting || newEmail.trim().length === 0}>
                                    {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                                    Send confirmation
                                </Button>
                            </DialogFooter>
                        </form>
                    )}

                    {step.kind === "sent" && (
                        <div className="grid gap-4">
                            <DialogHeader>
                                <DialogTitle className="flex items-center gap-2">
                                    <MailCheck className="h-5 w-5" />
                                    Check your inbox
                                </DialogTitle>
                                <DialogDescription>
                                    We sent a confirmation link to <strong>{step.currentEmail}</strong>. Open it within
                                    an hour, then confirm the link we send to <strong>{step.newEmail}</strong>. Your
                                    email address doesn&apos;t change until both are confirmed.
                                </DialogDescription>
                            </DialogHeader>
                            <p className="text-[0.8rem] text-muted-foreground">
                                No email? Check your spam folder. If {step.newEmail} is already used by another anon.li
                                account, no link is sent.
                            </p>
                            <DialogFooter>
                                <Button type="button" onClick={() => setOpen(false)}>
                                    Done
                                </Button>
                            </DialogFooter>
                        </div>
                    )}

                    {step.kind === "reauth" && (
                        <div className="grid gap-4">
                            <DialogHeader>
                                <DialogTitle>Sign in again to continue</DialogTitle>
                                <DialogDescription>
                                    For your security, changing your email address requires a recent sign-in. Sign in
                                    again, then come back here to change it.
                                </DialogDescription>
                            </DialogHeader>
                            <DialogFooter>
                                <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                                    Cancel
                                </Button>
                                <Button
                                    type="button"
                                    onClick={() =>
                                        signOutWithVaultCleanup(
                                            "email-settings-reauth",
                                            `/login?callbackUrl=${encodeURIComponent("/dashboard/settings")}`,
                                        )
                                    }
                                >
                                    Sign in again
                                </Button>
                            </DialogFooter>
                        </div>
                    )}
                </DialogContent>
            </Dialog>
        </div>
    )
}
