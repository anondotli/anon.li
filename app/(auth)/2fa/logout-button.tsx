"use client"

import { ChevronLeft } from "lucide-react"

import { buttonVariants } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { signOutWithVaultCleanup } from "@/lib/vault/api.client"

export function LogoutButton() {
    return (
        <button
            onClick={() => {
                void signOutWithVaultCleanup("2fa-logout")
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
