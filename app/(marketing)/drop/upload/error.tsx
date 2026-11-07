"use client"

import { AlertCircle, RefreshCcw } from "lucide-react"
import Link from "next/link"
import { useEffect } from "react"

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { createLogger } from "@/lib/logger"

const logger = createLogger("DropUploadError")

export default function DropUploadError({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
    useEffect(() => {
        logger.error("Error during file drop upload/encryption", error)
    }, [error])

    return (
        <div className="flex min-h-[60vh] w-full flex-col items-center justify-center px-4 py-12 sm:px-6">
            <Card className="w-full max-w-md border-destructive/20 shadow-lg">
                <CardHeader className="space-y-2 text-center">
                    <div className="mx-auto mb-2 flex h-16 w-16 items-center justify-center rounded-full bg-destructive/10 p-3 text-destructive">
                        <AlertCircle className="h-8 w-8" />
                    </div>
                    <CardTitle className="text-2xl text-destructive">Upload Failed</CardTitle>
                    <CardDescription className="text-base text-muted-foreground">
                        An error occurred during file encryption or upload.
                    </CardDescription>
                </CardHeader>
                <CardContent>
                    <Alert variant="destructive" className="bg-destructive/5">
                        <AlertTitle>Error Message</AlertTitle>
                        <AlertDescription className="mt-2 text-sm break-words">
                            {error.message || "Network error or encryption failure occurred."}
                        </AlertDescription>
                    </Alert>
                </CardContent>
                <CardFooter className="flex flex-col space-y-4 pt-4">
                    <Button onClick={() => retry()} className="flex w-full items-center justify-center gap-2" size="lg">
                        <RefreshCcw className="h-4 w-4" />
                        Try Again
                    </Button>
                    <Button variant="outline" asChild className="w-full">
                        <Link href="/drop">Back to Drop</Link>
                    </Button>
                </CardFooter>
            </Card>
        </div>
    )
}
