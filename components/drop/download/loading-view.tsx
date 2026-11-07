"use client"

import { Loader2 } from "lucide-react"

import { PageWrapper } from "./page-wrapper"

export function LoadingView() {
    return (
        <PageWrapper>
            <div className="text-center duration-500 animate-in fade-in">
                <div className="mx-auto mb-6 flex h-16 w-16 items-center justify-center rounded-2xl bg-muted/50">
                    <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
                </div>
                <p className="text-muted-foreground">Preparing your files...</p>
            </div>
        </PageWrapper>
    )
}
