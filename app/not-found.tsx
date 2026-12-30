import { ArrowLeft } from "lucide-react"
import Link from "next/link"

import { Button } from "@/components/ui/button"

export default function NotFound() {
    return (
        <main
            id="main-content"
            className="fixed inset-0 z-50 flex flex-col items-center justify-center overflow-hidden bg-background p-6"
        >
            {/* Background elements derived from landing page */}
            <div className="pointer-events-none fixed inset-0 z-[-1]">
                <div className="absolute inset-0 bg-[linear-gradient(to_right,#80808012_1px,transparent_1px),linear-gradient(to_bottom,#80808012_1px,transparent_1px)] [mask-image:radial-gradient(ellipse_60%_50%_at_50%_0%,#000_70%,transparent_100%)] bg-[size:24px_24px]" />
                <div className="absolute top-[20%] right-[20%] h-[40%] w-[40%] rounded-full bg-primary/10 opacity-70 blur-[120px]" />
            </div>

            <div className="space-y-8 text-center duration-700 animate-in fade-in slide-in-from-bottom-4">
                <div className="space-y-4">
                    <span
                        className="block font-serif text-9xl font-medium tracking-tighter text-primary opacity-20 select-none"
                        aria-hidden="true"
                    >
                        404
                    </span>
                    <h1 className="font-serif text-4xl font-medium tracking-tight md:text-5xl">Page not found</h1>
                    <p className="mx-auto max-w-md text-lg font-light text-muted-foreground">
                        Sorry, we couldn&apos;t find the page you&apos;re looking for. It might have been removed or
                        moved to a new address.
                    </p>
                </div>

                <div className="flex justify-center">
                    <Button asChild className="h-12 rounded-full px-8 text-base" size="lg">
                        <Link href="/">
                            <ArrowLeft className="mr-2 h-4 w-4" />
                            Back to Home
                        </Link>
                    </Button>
                </div>
            </div>
        </main>
    )
}
