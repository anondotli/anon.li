"use client"

import { ChevronLeft } from "lucide-react"
import { cn } from "@/lib/utils"
import { buttonVariants } from "@/components/ui/button"
import { signOutWithVaultCleanup } from "@/lib/vault/client"

export function LogoutButton() {
    return (
        <button
            onClick={() => {
                signOutWithVaultCleanup("2fa-logout")
            }}
            className={cn(
                buttonVariants({ variant: "ghost" }),
                "absolute top-4 left-4 font-serif transition-colors hover:bg-transparent hover:text-primary md:top-8 md:left-8",
            )}
        >
            <ChevronLeft className="mr-2 h-4 w-4" />
            Log out
        </button>
    )
}
