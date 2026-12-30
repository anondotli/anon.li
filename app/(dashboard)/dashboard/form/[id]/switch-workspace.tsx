"use client"

import { Building2, Loader2, User } from "lucide-react"
import { useRouter } from "next/navigation"
import { useState } from "react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import { authClient } from "@/lib/auth/client"
import type { FormWorkspace } from "@/lib/org/form-workspace"

/** Shown for a form in another of the visitor's workspaces, typically after following a link in an email. */
export function SwitchWorkspace({ organizationId, name }: FormWorkspace) {
    const router = useRouter()
    const [busy, setBusy] = useState(false)

    const switchWorkspace = async () => {
        setBusy(true)
        try {
            const { error } = await authClient.organization.setActive({ organizationId })
            if (error) {
                toast.error(error.message || "Failed to switch workspace")
                return
            }
            // Runs the page again, with its access checks, in the new workspace.
            router.refresh()
        } catch {
            toast.error("Couldn't reach the server. Please try again.")
        } finally {
            setBusy(false)
        }
    }

    return (
        <EmptyState
            icon={organizationId ? Building2 : User}
            title={organizationId ? `This form belongs to ${name}` : "This form is in your personal workspace"}
            description="You have another workspace open. Switch to see this form."
            action={
                <Button onClick={switchWorkspace} disabled={busy}>
                    {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                    Switch workspace
                </Button>
            }
        />
    )
}
