import { Skeleton } from "@/components/ui/skeleton"

export default function BillingLoading() {
    return (
        <div className="max-w-5xl space-y-10">
            <div className="space-y-6">
                <div>
                    <Skeleton className="mb-2 h-9 w-32" />
                    <Skeleton className="h-5 w-64" />
                </div>

                <div className="overflow-hidden rounded-3xl border border-border/40 bg-secondary/10 shadow-sm">
                    <div className="border-b border-border/40 bg-secondary/30 p-8 pb-6">
                        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
                            <div className="space-y-2">
                                <Skeleton className="h-8 w-48" />
                                <Skeleton className="h-4 w-44" />
                            </div>
                            <Skeleton className="h-10 w-full rounded-full sm:w-44" />
                        </div>
                    </div>
                    <div className="p-8">
                        <div className="grid gap-6 md:grid-cols-3">
                            {[1, 2].map((i) => (
                                <div key={i} className="space-y-2">
                                    <Skeleton className="h-4 w-24" />
                                    <Skeleton className="h-7 w-32" />
                                </div>
                            ))}
                        </div>
                    </div>
                </div>
            </div>

            <div className="space-y-6">
                <Skeleton className="h-7 w-40" />
                <div className="flex items-center justify-between rounded-lg border bg-card p-6">
                    <div className="space-y-2">
                        <Skeleton className="h-5 w-32" />
                        <Skeleton className="h-4 w-64" />
                    </div>
                    <Skeleton className="h-5 w-5 rounded" />
                </div>
            </div>
        </div>
    )
}
