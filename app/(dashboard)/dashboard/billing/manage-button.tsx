"use client"

import { isRedirectError } from "next/dist/client/components/redirect-error"
import { useTransition } from "react"
import { toast } from "sonner"

import { createPortalSession } from "@/actions/create-portal-session"
import { Button } from "@/components/ui/button"
import { createLogger } from "@/lib/logger"
import { cn } from "@/lib/utils"

const logger = createLogger("ManageSubscription")

interface ManageSubscriptionButtonProps {
    label?: string
    variant?: "default" | "destructive" | "outline" | "secondary" | "ghost" | "link"
    className?: string
}

export function ManageSubscriptionButton({
    label = "Manage Subscription",
    variant = "secondary",
    className,
}: ManageSubscriptionButtonProps) {
    const [isPending, startTransition] = useTransition()

    const handleManage = () => {
        startTransition(async () => {
            try {
                const result = await createPortalSession()
                if (result?.status === "error") {
                    toast.error(result.message)
                }
            } catch (error) {
                // The redirect to Stripe also arrives as a rejection.
                if (isRedirectError(error)) return
                logger.error("Failed to open the billing portal", error)
                toast.error("Couldn't open the billing portal. Please try again.")
            }
        })
    }

    return (
        <Button
            onClick={handleManage}
            disabled={isPending}
            variant={variant}
            className={cn(
                "rounded-full px-6",
                variant === "default"
                    ? "bg-primary text-primary-foreground hover:bg-primary/90"
                    : "opacity-100 hover:bg-secondary/80",
                className,
            )}
        >
            {isPending ? "Loading..." : label}
        </Button>
    )
}
