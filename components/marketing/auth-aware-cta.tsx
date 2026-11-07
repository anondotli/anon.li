import { ArrowRight, Sparkles } from "lucide-react"
import Link from "next/link"

import { Button } from "@/components/ui/button"

export function HeroAuthCta() {
    return (
        <div className="flex w-full flex-col justify-center gap-3 sm:w-auto sm:flex-row sm:gap-4">
            <Button
                asChild
                size="lg"
                className="rounded-full bg-primary px-6 font-medium text-primary-foreground shadow-lg shadow-primary/10 transition-all duration-200 hover:bg-primary/90"
            >
                <Link href="/register">
                    Get Started Free <ArrowRight className="ml-2 h-4 w-4" />
                </Link>
            </Button>
            <Button
                variant="outline"
                size="lg"
                asChild
                className="rounded-full border-primary/20 bg-background px-6 font-medium transition-colors"
            >
                <Link href="/pricing">
                    View Pricing <Sparkles className="ml-2 h-4 w-4 text-muted-foreground" />
                </Link>
            </Button>
        </div>
    )
}

export function CtaAuthButtons() {
    return (
        <div className="flex flex-col justify-center gap-3 pt-4 sm:flex-row">
            <Button
                asChild
                size="lg"
                variant="secondary"
                className="rounded-full border-none bg-background px-6 font-medium text-foreground transition-colors hover:bg-secondary sm:px-8"
            >
                <Link href="/register">
                    Create Free Account <ArrowRight className="ml-2 h-4 w-4" />
                </Link>
            </Button>
            <Button
                asChild
                size="lg"
                variant="outline"
                className="rounded-full bg-background/70 px-6 font-medium text-foreground hover:bg-primary-foreground/40 sm:px-8"
            >
                <Link href="/pricing">
                    View Pricing <Sparkles className="ml-2 h-4 w-4" />
                </Link>
            </Button>
        </div>
    )
}
