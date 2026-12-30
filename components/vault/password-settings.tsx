"use client"

import { ArrowLeft, KeyRound } from "lucide-react"
import * as React from "react"
import { toast } from "sonner"

import { SlowKeyNotice } from "@/components/shared/slow-key-notice"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { useVault } from "@/components/vault/vault-provider"
import { authClient } from "@/lib/auth/client"
import { isVaultRateLimited, readVaultApiData, signOutWithVaultCleanup, VaultApiError } from "@/lib/vault/api.client"
import {
    base64UrlToArrayBuffer,
    arrayBufferToBase64Url,
    deriveAuthSecret,
    derivePasswordKEK,
    generateSalt,
    unwrapVaultKey,
    wrapVaultKey,
} from "@/lib/vault/crypto"
import { isVaultSessionFresh, SESSION_NOT_FRESH_ERROR_CODE } from "@/lib/vault/session-freshness"
import { broadcastVaultMessage } from "@/lib/vault/sync"
import { clearTrustedBrowserState } from "@/lib/vault/trusted-browser"

export function PasswordSettings() {
    const { data: session } = authClient.useSession()
    const { getVaultKey, unlockWithPassword } = useVault()
    const [currentPassword, setCurrentPassword] = React.useState("")
    const [newPassword, setNewPassword] = React.useState("")
    const [confirmPassword, setConfirmPassword] = React.useState("")
    const [isSubmitting, setIsSubmitting] = React.useState(false)
    const [step, setStep] = React.useState<1 | 2>(1)
    // The change-password endpoint only accepts a recently created session.
    // Detect a stale one up front instead of failing after the whole form.
    const [needsReauth, setNeedsReauth] = React.useState(false)
    const sessionCreatedAt = session?.session?.createdAt

    const isSessionStale = () => sessionCreatedAt != null && !isVaultSessionFresh(sessionCreatedAt)

    const onSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
        event.preventDefault()

        if (step === 1) {
            if (!currentPassword) {
                toast.error("Enter your current password")
                return
            }

            if (isSessionStale()) {
                setNeedsReauth(true)
                return
            }

            setIsSubmitting(true)
            try {
                const materials = await readVaultApiData<{
                    vaultSalt: string
                    passwordWrappedVaultKey: string
                }>("/api/vault/unlock")

                const currentPasswordKey = await derivePasswordKEK(currentPassword, materials.vaultSalt)
                try {
                    await unwrapVaultKey(base64UrlToArrayBuffer(materials.passwordWrappedVaultKey), currentPasswordKey)
                } catch {
                    toast.error("Current password is incorrect")
                    return
                }

                setStep(2)
            } catch (error) {
                // An API failure (e.g. rate limiting) says nothing about the password.
                toast.error(error instanceof Error ? error.message : "Couldn't verify your current password")
            } finally {
                setIsSubmitting(false)
            }

            return
        }

        if (!session?.user?.email) {
            toast.error("No active session found")
            return
        }

        const vaultKey = getVaultKey()
        if (!vaultKey) {
            toast.error("Unlock your vault before changing your password")
            return
        }

        if (newPassword.length < 12) {
            toast.error("New password must be at least 12 characters")
            return
        }

        if (newPassword !== confirmPassword) {
            toast.error("New passwords do not match")
            return
        }

        setIsSubmitting(true)

        try {
            const bootstrap = await readVaultApiData<{ authSalt: string }>("/api/vault/bootstrap", {
                method: "POST",
                body: JSON.stringify({ email: session.user.email }),
            })

            const newAuthSalt = arrayBufferToBase64Url(generateSalt())
            const newVaultSalt = arrayBufferToBase64Url(generateSalt())
            const [currentAuthSecretBytes, newAuthSecretBytes, newPasswordKey] = await Promise.all([
                deriveAuthSecret(currentPassword, bootstrap.authSalt),
                deriveAuthSecret(newPassword, newAuthSalt),
                derivePasswordKEK(newPassword, newVaultSalt),
            ])
            const currentAuthSecret = arrayBufferToBase64Url(currentAuthSecretBytes)
            const newAuthSecret = arrayBufferToBase64Url(newAuthSecretBytes)
            const newPasswordWrappedVaultKey = arrayBufferToBase64Url(await wrapVaultKey(vaultKey, newPasswordKey))

            const result = await readVaultApiData<{ vaultGeneration: number; vaultId: string }>(
                "/api/vault/change-password",
                {
                    method: "POST",
                    body: JSON.stringify({
                        currentAuthSecret,
                        newAuthSecret,
                        newAuthSalt,
                        newVaultSalt,
                        newPasswordWrappedVaultKey,
                        revokeOtherSessions: true,
                    }),
                },
            )

            await clearTrustedBrowserState()
            broadcastVaultMessage({
                type: "VAULT_ROTATED",
                vaultGeneration: result.vaultGeneration,
                vaultId: result.vaultId,
                timestamp: Date.now(),
                source: "password-settings",
            })

            try {
                await unlockWithPassword(newPassword)
            } catch (error) {
                toast.warning(
                    isVaultRateLimited(error)
                        ? `Password changed, but your vault is locked. ${error.message}`
                        : "Password changed, but your vault is locked. Unlock it with your new password.",
                )
            }

            setCurrentPassword("")
            setNewPassword("")
            setConfirmPassword("")
            setStep(1)
            toast.success("Password updated")
        } catch (error) {
            // The server is authoritative on freshness (the local check above is
            // only an early hint, and the session can age while the form is open).
            if (error instanceof VaultApiError && error.code === SESSION_NOT_FRESH_ERROR_CODE) {
                setNeedsReauth(true)
                return
            }
            toast.error(error instanceof Error ? error.message : "Password change failed")
        } finally {
            setIsSubmitting(false)
        }
    }

    return (
        <Card className="rounded-3xl border-border/40 shadow-sm">
            <CardHeader className="p-6 pb-4 sm:p-8 sm:pb-4">
                <CardTitle className="font-serif text-xl font-medium">Change password</CardTitle>
                <CardDescription>
                    Rotate the password that derives your sign-in secret and vault unlock key.
                </CardDescription>
            </CardHeader>
            <CardContent className="p-6 pt-4 sm:p-8 sm:pt-4">
                {needsReauth ? (
                    <div role="alert" className="grid gap-3 rounded-xl border border-border/60 bg-muted/40 p-4">
                        <p className="text-sm text-muted-foreground">
                            For your security, changing your password requires a recent sign-in. Sign in again, then
                            come back here to change it.
                        </p>
                        <Button
                            type="button"
                            className="h-11 sm:w-fit"
                            onClick={() =>
                                signOutWithVaultCleanup(
                                    "password-settings-reauth",
                                    `/login?callbackUrl=${encodeURIComponent("/dashboard/settings")}`,
                                )
                            }
                        >
                            Sign in again
                        </Button>
                    </div>
                ) : (
                    <form onSubmit={onSubmit} className="grid gap-4">
                        {step === 1 && (
                            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                                <Input
                                    id="current-password"
                                    type="password"
                                    aria-label="Current password"
                                    value={currentPassword}
                                    onChange={(event) => setCurrentPassword(event.target.value)}
                                    autoComplete="current-password"
                                    className="h-11 flex-1 px-4 py-0"
                                    placeholder="Enter your current password"
                                    disabled={isSubmitting}
                                    required
                                />
                                <Button
                                    type="submit"
                                    className="h-11 sm:w-fit"
                                    disabled={isSubmitting || currentPassword.length === 0}
                                >
                                    <KeyRound className="mr-2 h-4 w-4" />
                                    {isSubmitting ? "Checking..." : "Next"}
                                </Button>
                            </div>
                        )}

                        {step === 2 && (
                            <>
                                <div className="space-y-2">
                                    <Label htmlFor="new-password">New password</Label>
                                    <Input
                                        id="new-password"
                                        type="password"
                                        value={newPassword}
                                        onChange={(event) => setNewPassword(event.target.value)}
                                        autoComplete="new-password"
                                        className="h-11 px-4 py-0"
                                        placeholder="Create a new password"
                                        disabled={isSubmitting}
                                        required
                                    />
                                </div>
                                <div className="space-y-2">
                                    <Label htmlFor="confirm-new-password">Confirm new password</Label>
                                    <Input
                                        id="confirm-new-password"
                                        type="password"
                                        value={confirmPassword}
                                        onChange={(event) => setConfirmPassword(event.target.value)}
                                        autoComplete="new-password"
                                        className="h-11 px-4 py-0"
                                        placeholder="Re-enter your new password"
                                        disabled={isSubmitting}
                                        required
                                    />
                                </div>
                            </>
                        )}

                        <SlowKeyNotice active={isSubmitting} />

                        {step === 2 && (
                            <div className="flex w-full justify-end gap-2">
                                <Button
                                    type="button"
                                    variant="outline"
                                    className="h-11"
                                    onClick={() => setStep(1)}
                                    disabled={isSubmitting}
                                >
                                    <ArrowLeft className="mr-2 h-4 w-4" />
                                    Back
                                </Button>
                                <Button type="submit" className="h-11 w-full sm:w-fit" disabled={isSubmitting}>
                                    <KeyRound className="mr-2 h-4 w-4" />
                                    {isSubmitting ? "Updating..." : "Change password"}
                                </Button>
                            </div>
                        )}
                    </form>
                )}
            </CardContent>
        </Card>
    )
}
