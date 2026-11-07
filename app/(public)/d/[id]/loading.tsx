import { Skeleton } from "@/components/ui/skeleton"

export default function DropDownloadLoading() {
    return (
        <div className="flex min-h-[60vh] items-center justify-center">
            <div className="w-full max-w-md space-y-6 p-6">
                <div className="space-y-2 text-center">
                    <Skeleton className="mx-auto h-8 w-48" />
                    <Skeleton className="mx-auto h-4 w-64" />
                </div>
                <div className="space-y-3">
                    {[1, 2].map((i) => (
                        <div key={i} className="flex items-center justify-between rounded-lg border p-4">
                            <div className="space-y-1">
                                <Skeleton className="h-5 w-40" />
                                <Skeleton className="h-4 w-24" />
                            </div>
                            <Skeleton className="h-8 w-8" />
                        </div>
                    ))}
                </div>
                <Skeleton className="h-12 w-full rounded-full" />
            </div>
        </div>
    )
}
