"use client"

import { X, Plus, RefreshCw, Save } from "lucide-react"
import { useState, useEffect } from "react"
import { toast } from "sonner"

import { getReservedAliases, updateReservedAliases } from "@/actions/admin"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"

export function ReservedAliasesEditor() {
    const [aliases, setAliases] = useState<string[]>([])
    const [newAlias, setNewAlias] = useState("")
    const [loading, setLoading] = useState(true)
    const [loadError, setLoadError] = useState<string | null>(null)
    const [loadAttempt, setLoadAttempt] = useState(0)
    const [saving, setSaving] = useState(false)
    const [hasChanges, setHasChanges] = useState(false)
    const [originalAliases, setOriginalAliases] = useState<string[]>([])

    useEffect(() => {
        let cancelled = false
        const fetchAliases = async () => {
            try {
                const result = await getReservedAliases()
                if (cancelled) return
                if (result.data) {
                    setAliases(result.data)
                    setOriginalAliases(result.data)
                } else {
                    setLoadError(result.error ?? "Operation failed")
                }
            } catch {
                if (!cancelled) setLoadError("The server could not be reached")
            } finally {
                if (!cancelled) setLoading(false)
            }
        }
        void fetchAliases()
        return () => {
            cancelled = true
        }
    }, [loadAttempt])

    const retryLoad = () => {
        setLoadError(null)
        setLoading(true)
        setLoadAttempt((attempt) => attempt + 1)
    }

    const addAlias = () => {
        const normalized = newAlias.toLowerCase().trim()
        if (!normalized) return
        if (!/^[a-z0-9._-]+$/.test(normalized)) {
            toast.error("Invalid alias format. Use only letters, numbers, dots, hyphens, and underscores.")
            return
        }
        if (aliases.includes(normalized)) {
            toast.error("Alias already exists")
            return
        }
        setAliases([...aliases, normalized].sort())
        setNewAlias("")
        setHasChanges(true)
    }

    const removeAlias = (alias: string) => {
        setAliases(aliases.filter((a) => a !== alias))
        setHasChanges(true)
    }

    const handleSave = async () => {
        setSaving(true)
        try {
            const result = await updateReservedAliases(aliases)

            if (result.error) {
                throw new Error(result.error)
            }

            if (result.data) {
                setAliases(result.data)
                setOriginalAliases(result.data)
            }
            setHasChanges(false)
            toast.success("Reserved aliases saved")
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Failed to save reserved aliases")
        } finally {
            setSaving(false)
        }
    }

    const handleCancel = () => {
        setAliases(originalAliases)
        setHasChanges(false)
    }

    if (loading) {
        return (
            <Card>
                <CardHeader>
                    <CardTitle>Reserved Aliases</CardTitle>
                </CardHeader>
                <CardContent>
                    <div className="text-muted-foreground">Loading...</div>
                </CardContent>
            </Card>
        )
    }

    // Saving replaces the whole stored list, so the editor must never open
    // without it.
    if (loadError) {
        return (
            <Card>
                <CardHeader>
                    <CardTitle>Reserved Aliases</CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                    <p role="alert" className="text-sm text-destructive">
                        Couldn&apos;t load the reserved aliases: {loadError}.
                    </p>
                    <Button variant="outline" onClick={retryLoad}>
                        <RefreshCw className="mr-2 h-4 w-4" />
                        Retry
                    </Button>
                </CardContent>
            </Card>
        )
    }

    return (
        <Card>
            <CardHeader>
                <CardTitle>Reserved Aliases</CardTitle>
                <CardDescription>
                    These local parts cannot be claimed by users on the primary domain. Common examples: admin, support,
                    abuse, postmaster.
                </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
                <div className="flex gap-2">
                    <Input
                        placeholder="Add reserved alias..."
                        value={newAlias}
                        onChange={(e) => setNewAlias(e.target.value)}
                        onKeyDown={(e) => e.key === "Enter" && addAlias()}
                    />
                    <Button variant="outline" onClick={addAlias}>
                        <Plus className="mr-2 h-4 w-4" />
                        Add
                    </Button>
                </div>

                <div className="flex min-h-[100px] flex-wrap gap-2 rounded-lg border bg-muted/30 p-3">
                    {aliases.length === 0 ? (
                        <span className="text-sm text-muted-foreground">No reserved aliases</span>
                    ) : (
                        aliases.map((alias) => (
                            <Badge key={alias} variant="secondary" className="gap-1 pr-1">
                                {alias}
                                <button
                                    onClick={() => removeAlias(alias)}
                                    className="ml-1 rounded p-0.5 hover:bg-destructive/20"
                                    aria-label={`Remove ${alias}`}
                                >
                                    <X className="h-3 w-3" />
                                </button>
                            </Badge>
                        ))
                    )}
                </div>

                {hasChanges && (
                    <div className="flex justify-end gap-2">
                        <Button variant="outline" onClick={handleCancel}>
                            Cancel
                        </Button>
                        <Button onClick={handleSave} disabled={saving}>
                            <Save className="mr-2 h-4 w-4" />
                            {saving ? "Saving..." : "Save Changes"}
                        </Button>
                    </div>
                )}
            </CardContent>
        </Card>
    )
}
