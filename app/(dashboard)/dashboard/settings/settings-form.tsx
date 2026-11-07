"use client"

import { useActionState, useEffect } from "react"
import { useFormStatus } from "react-dom"
import { toast } from "sonner" // Assuming sonner or similar toaster is used, usually shadcn uses sonner or useToast

import { updateProfile, type State } from "@/actions/update-profile"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

const initialState: State = null

function SubmitButton() {
    const { pending } = useFormStatus()
    return (
        <Button className="h-8 rounded-full px-5 text-xs" type="submit" disabled={pending}>
            {pending ? "Saving..." : "Save"}
        </Button>
    )
}

export function SettingsForm({ user }: { user: { name?: string | null; email?: string | null } }) {
    const [state, formAction] = useActionState(updateProfile, initialState)

    useEffect(() => {
        if (state?.status === "success") {
            toast.success(state.message) // Fallback if toast not available? Or check if sonner installed.
        } else if (state?.status === "error") {
            toast.error(state.message)
        }
    }, [state])

    return (
        <form action={formAction}>
            <Card className="rounded-3xl border-border/40 shadow-sm">
                <CardHeader className="p-6 pb-3">
                    <CardTitle className="font-serif text-xl font-medium">Profile</CardTitle>
                    <CardDescription>Update your personal information.</CardDescription>
                </CardHeader>
                <CardContent className="space-y-5 p-6 pt-3">
                    <div className="space-y-2">
                        <Label htmlFor="name" className="text-sm font-medium">
                            Display Name
                        </Label>
                        <div className="relative">
                            <Input
                                id="name"
                                name="name"
                                // React resets uncontrolled fields after a form action;
                                // the action echoes the submitted name back so an
                                // invalid entry isn't wiped.
                                defaultValue={state?.name ?? user.name ?? ""}
                                placeholder="John Doe"
                                required
                                minLength={2}
                                maxLength={50}
                                autoComplete="name"
                                aria-invalid={state?.status === "error" || undefined}
                                aria-describedby={state?.status === "error" ? "name-error" : undefined}
                                className="h-12 rounded-xl border-border/40 pr-24 focus:ring-primary/10"
                            />
                            <div className="absolute top-1/2 right-2 -translate-y-1/2">
                                <SubmitButton />
                            </div>
                        </div>
                        {state?.status === "error" && (
                            <p id="name-error" className="text-[0.8rem] text-destructive">
                                {state.message}
                            </p>
                        )}
                    </div>
                    <div className="space-y-2">
                        <Label htmlFor="email" className="text-sm font-medium">
                            Email Address
                        </Label>
                        <Input
                            id="email"
                            defaultValue={user.email || ""}
                            disabled
                            className="h-12 rounded-xl border-border/40 bg-secondary/50"
                        />
                        <p className="text-[0.8rem] font-light text-muted-foreground">
                            Your email address is managed by your login provider.
                        </p>
                    </div>
                </CardContent>
            </Card>
        </form>
    )
}
