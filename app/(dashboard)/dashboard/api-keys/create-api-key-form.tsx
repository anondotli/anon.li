"use client"

import { Loader2, Plus, Copy, Check } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"

import { createApiKeyAction } from "@/actions/api-key"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { useTransientState } from "@/hooks/use-transient-state"

export function CreateApiKeyForm() {
    const [isLoading, setIsLoading] = useState(false)
    const [newKey, setNewKey] = useState<string | null>(null)

    async function onSubmit(formData: FormData) {
        setIsLoading(true)
        setNewKey(null)

        try {
            const result = await createApiKeyAction(formData)
            if (result.error) {
                toast.error(result.error)
            } else if (result.data?.key) {
                setNewKey(result.data.key)
                toast.success("API Key created successfully")
            }
        } catch {
            toast.error("An error occurred")
        } finally {
            setIsLoading(false)
        }
    }

    const { value: hasCopied, setTransientValue: showCopied } = useTransientState(false)
    const copyToClipboard = async () => {
        if (!newKey) return
        try {
            if (navigator.clipboard && window.isSecureContext) {
                await navigator.clipboard.writeText(newKey)
            } else {
                // Fallback for non-secure contexts
                const textArea = document.createElement("textarea")
                textArea.value = newKey
                textArea.style.position = "fixed"
                textArea.style.left = "-999999px"
                document.body.appendChild(textArea)
                textArea.select()
                document.execCommand("copy")
                document.body.removeChild(textArea)
            }
            showCopied(true, 2000)
            toast.success("Copied to clipboard")
        } catch {
            toast.error("Failed to copy to clipboard")
        }
    }

    return (
        <div className="space-y-4">
            {newKey && (
                <div className="mb-6 rounded-xl border border-primary/20 bg-primary/10 p-4 animate-in fade-in slide-in-from-top-2">
                    <div className="flex flex-col gap-2">
                        <p className="text-sm font-medium text-primary">New API Key generated!</p>
                        <p className="text-xs text-muted-foreground">
                            Make sure to copy it now. You won&apos;t be able to see it again.
                        </p>
                        <div className="mt-2 flex items-center gap-2">
                            <code className="flex-1 rounded-lg border border-border bg-background p-2 font-mono text-sm break-all">
                                {newKey}
                            </code>
                            <Button size="icon" variant="ghost" aria-label="Copy API key" onClick={copyToClipboard}>
                                {hasCopied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                            </Button>
                        </div>
                    </div>
                </div>
            )}

            <form action={onSubmit} className="flex flex-col items-end gap-3 sm:flex-row">
                <div className="grid w-full flex-1 gap-1.5">
                    <Label htmlFor="label">Label</Label>
                    <Input id="label" name="label" placeholder="e.g. Personal Project" required />
                </div>
                <Button type="submit" disabled={isLoading}>
                    {isLoading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Plus className="mr-2 h-4 w-4" />}
                    Create New Key
                </Button>
            </form>
        </div>
    )
}
