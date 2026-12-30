"use client"

import { Trash2, ToggleLeft, ToggleRight } from "lucide-react"
import { useRouter } from "next/navigation"
import { useState } from "react"
import { toast } from "sonner"

import { toggleAlias, deleteAlias } from "@/actions/admin"
import { ConfirmDialog } from "@/components/admin/confirm-dialog"
import { Button } from "@/components/ui/button"

interface Alias {
    id: string
    email: string
    active: boolean
    /** Set when the alias was disabled by an abuse takedown. */
    takenDown: boolean
    /** On anon.li itself, where a deleted address stays reserved. */
    sharedDomain: boolean
}

function afterDeletion(alias: Alias): string {
    if (!alias.sharedDomain) return "Whoever controls its domain can create the address again."
    if (alias.takenDown) return "The address stays reserved, and nobody can create it again."
    return "The address stays reserved, and only its former owner can create it again."
}

export function AliasActions({ alias }: { alias: Alias }) {
    const router = useRouter()
    const [showDeleteDialog, setShowDeleteDialog] = useState(false)
    const [showToggleDialog, setShowToggleDialog] = useState(false)
    const [loading, setLoading] = useState(false)

    const handleToggle = async () => {
        setLoading(true)
        try {
            const result = await toggleAlias(alias.id, !alias.active)
            if (result.error) {
                toast.error(result.error)
            } else {
                toast.success(`Alias ${alias.active ? "disabled" : "enabled"} successfully`)
                router.refresh()
            }
        } catch {
            toast.error("Failed to update alias")
        } finally {
            setLoading(false)
        }
    }

    const handleDelete = async () => {
        setLoading(true)
        try {
            const result = await deleteAlias(alias.id)
            if (result.error) {
                toast.error(result.error)
            } else {
                toast.success("Alias deleted successfully")
                router.push("/admin/aliases")
            }
        } catch {
            toast.error("Failed to delete alias")
        } finally {
            setLoading(false)
        }
    }

    return (
        <>
            <div className="flex gap-2">
                <Button variant="outline" size="sm" onClick={() => setShowToggleDialog(true)}>
                    {alias.active ? (
                        <>
                            <ToggleRight className="mr-2 h-4 w-4" />
                            Disable
                        </>
                    ) : (
                        <>
                            <ToggleLeft className="mr-2 h-4 w-4" />
                            Enable
                        </>
                    )}
                </Button>
                <Button variant="destructive" size="sm" onClick={() => setShowDeleteDialog(true)}>
                    <Trash2 className="mr-2 h-4 w-4" />
                    Delete
                </Button>
            </div>

            <ConfirmDialog
                open={showToggleDialog}
                onOpenChange={setShowToggleDialog}
                title={alias.active ? "Disable Alias" : "Enable Alias"}
                description={
                    alias.active
                        ? `This will stop forwarding emails to ${alias.email}. The alias will remain reserved.`
                        : alias.takenDown
                          ? `This restores ${alias.email} from its abuse takedown: forwarding resumes and the owner's ToS strike for it is removed.`
                          : `This will resume forwarding emails to ${alias.email}.`
                }
                confirmLabel={alias.active ? "Disable" : "Enable"}
                variant={alias.active ? "destructive" : "default"}
                onConfirm={handleToggle}
                loading={loading}
            />

            <ConfirmDialog
                open={showDeleteDialog}
                onOpenChange={setShowDeleteDialog}
                title="Delete Alias"
                description={`Are you sure you want to delete ${alias.email}? This action cannot be undone. ${afterDeletion(alias)}`}
                confirmLabel="Delete Alias"
                onConfirm={handleDelete}
                loading={loading}
            />
        </>
    )
}
