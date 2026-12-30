"use client"

import { Loader2, Trash2, AlertTriangle, Mail, FileText, Globe, Settings } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"

import { deleteAccountAction } from "@/actions/settings"
import {
    AlertDialog,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
    AlertDialogTrigger,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { authClient } from "@/lib/auth/client"
import { clearVaultForSignOut, signOutWithVaultCleanup } from "@/lib/vault/api.client"
import { clearOrgVaultKeyCache } from "@/lib/vault/org-vault.client"
import { clearVaultRuntime } from "@/lib/vault/runtime"
import { isVaultSessionFresh, SESSION_NOT_FRESH_ERROR_CODE } from "@/lib/vault/session-freshness"

export function DeleteAccountSection() {
    const { data: session } = authClient.useSession()
    const [loading, setLoading] = useState(false)
    const [open, setOpen] = useState(false)
    const [needsReauth, setNeedsReauth] = useState(false)
    const [confirmText, setConfirmText] = useState("")

    const isConfirmed = confirmText === "DELETE"

    const handleDelete = async () => {
        if (!isConfirmed) return

        setLoading(true)
        try {
            const res = await deleteAccountAction()
            if (res?.code === SESSION_NOT_FRESH_ERROR_CODE) {
                setNeedsReauth(true)
                return
            }
            if (res?.error) {
                toast.error(res.error)
            } else {
                toast.success("Account deleted")
                // Same local cleanup as sign-out: forget the trusted-browser
                // capsule + device key, drop in-memory keys, and make other tabs
                // lock and leave. The server session is already gone, so there's
                // nothing for authClient.signOut to revoke.
                clearVaultRuntime()
                clearOrgVaultKeyCache()
                await clearVaultForSignOut("delete-account")
                window.location.replace("/")
            }
            setOpen(false)
        } catch {
            toast.error("Failed to delete account")
            setOpen(false)
        } finally {
            setLoading(false)
        }
    }

    const handleOpenChange = (isOpen: boolean) => {
        setOpen(isOpen)
        if (isOpen) {
            // The server is authoritative on freshness; this only spares the
            // user a confirmation it would reject.
            const createdAt = session?.session?.createdAt
            setNeedsReauth(createdAt != null && !isVaultSessionFresh(createdAt))
        } else {
            setConfirmText("")
        }
    }

    const deletedItems = [
        { icon: Mail, label: "All email aliases" },
        { icon: Globe, label: "Custom domains" },
        { icon: FileText, label: "Uploaded files" },
        { icon: Settings, label: "Account settings" },
    ]

    return (
        <Card className="overflow-hidden rounded-3xl border-destructive/30">
            <CardHeader className="pb-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-destructive/10">
                            <Trash2 className="h-5 w-5 text-destructive" />
                        </div>
                        <div>
                            <CardTitle className="text-lg font-medium text-destructive">Danger Zone</CardTitle>
                            <CardDescription className="text-sm">Permanently delete your account</CardDescription>
                        </div>
                    </div>
                    <AlertDialog open={open} onOpenChange={handleOpenChange}>
                        <AlertDialogTrigger asChild>
                            <Button variant="destructive" size="sm">
                                <Trash2 className="mr-2 h-4 w-4" />
                                Delete
                            </Button>
                        </AlertDialogTrigger>
                        <AlertDialogContent>
                            {needsReauth ? (
                                <>
                                    <AlertDialogHeader>
                                        <AlertDialogTitle>Sign in again to continue</AlertDialogTitle>
                                        <AlertDialogDescription>
                                            For your security, deleting your account requires a recent sign-in. Sign in
                                            again, then come back here to delete it.
                                        </AlertDialogDescription>
                                    </AlertDialogHeader>
                                    <AlertDialogFooter>
                                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                                        <Button
                                            onClick={() =>
                                                signOutWithVaultCleanup(
                                                    "delete-account-reauth",
                                                    `/login?callbackUrl=${encodeURIComponent("/dashboard/settings")}`,
                                                )
                                            }
                                        >
                                            Sign in again
                                        </Button>
                                    </AlertDialogFooter>
                                </>
                            ) : (
                                <>
                                    <AlertDialogHeader>
                                        <AlertDialogTitle className="flex items-center gap-2">
                                            <AlertTriangle className="h-5 w-5 text-destructive" />
                                            Are you absolutely sure?
                                        </AlertDialogTitle>
                                        <AlertDialogDescription>
                                            This action cannot be undone. Your aliases, domains, files, drops, API keys,
                                            sign-in credentials, and encrypted vault access are revoked immediately. Any
                                            saved local browser trust stops working once this account is deleted. The
                                            account record is removed from live systems immediately if deletion
                                            succeeds.
                                        </AlertDialogDescription>
                                    </AlertDialogHeader>
                                    <div className="space-y-2 py-4">
                                        <Label htmlFor="confirm" className="text-sm font-medium">
                                            Type <span className="font-mono font-bold text-destructive">DELETE</span> to
                                            confirm
                                        </Label>
                                        <Input
                                            id="confirm"
                                            value={confirmText}
                                            onChange={(e) => setConfirmText(e.target.value)}
                                            placeholder="Type DELETE here"
                                            className="font-mono"
                                            autoComplete="off"
                                        />
                                    </div>
                                    <AlertDialogFooter>
                                        <AlertDialogCancel disabled={loading}>Cancel</AlertDialogCancel>
                                        <Button
                                            onClick={handleDelete}
                                            variant="destructive"
                                            disabled={loading || !isConfirmed}
                                        >
                                            {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                                            {loading ? "Deleting..." : "Delete Account"}
                                        </Button>
                                    </AlertDialogFooter>
                                </>
                            )}
                        </AlertDialogContent>
                    </AlertDialog>
                </div>
            </CardHeader>
            <CardContent>
                <div className="space-y-3 rounded-xl border border-destructive/20 bg-destructive/5 p-4">
                    <div className="flex items-start gap-2">
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
                        <p className="text-sm text-muted-foreground">
                            Once you delete your account, there is no going back. This action is permanent and cannot be
                            undone.
                        </p>
                    </div>
                    <div className="border-t border-destructive/10 pt-2">
                        <p className="mb-2 text-xs font-medium text-muted-foreground">This will permanently delete:</p>
                        <div className="grid grid-cols-2 gap-1.5">
                            {deletedItems.map((item) => (
                                <div key={item.label} className="flex items-center gap-2 text-xs text-muted-foreground">
                                    <item.icon className="h-3 w-3" />
                                    <span>{item.label}</span>
                                </div>
                            ))}
                        </div>
                    </div>
                </div>
            </CardContent>
        </Card>
    )
}
