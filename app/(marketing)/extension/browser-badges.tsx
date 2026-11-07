"use client"

import { Globe } from "lucide-react"

import { Icons } from "@/components/shared/icons"
import { Button } from "@/components/ui/button"

export function BrowserBadges() {
    return (
        <div className="flex flex-col justify-center gap-4 sm:flex-row">
            <Button asChild size="xl" className="h-16 gap-3 rounded-full px-10 text-lg font-medium">
                <a
                    href="https://chromewebstore.google.com/detail/ieepggikhdopllhlbdndnlmoflhaeohp"
                    target="_blank"
                    rel="noopener noreferrer"
                >
                    <Icons.chrome className="h-5 w-5" />
                    Add to Chrome
                </a>
            </Button>
            <Button
                asChild
                size="xl"
                variant="outline"
                className="h-16 gap-3 rounded-full bg-background px-10 text-lg font-medium"
            >
                <a
                    href="https://addons.mozilla.org/en-US/firefox/addon/anon-li/"
                    target="_blank"
                    rel="noopener noreferrer"
                >
                    <Globe className="h-5 w-5" />
                    Add to Firefox
                </a>
            </Button>
        </div>
    )
}
