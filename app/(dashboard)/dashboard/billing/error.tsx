"use client"

import { AlertCircle, RefreshCcw, ArrowLeft } from "lucide-react"
import Link from "next/link"
import { useEffect } from "react"

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { createLogger } from "@/lib/logger"

const logger = createLogger("BillingError")

export default function BillingError({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
    useEffect(() => {
        // Log the error using our unified logger
        logger.error("BillingPageError", "Error in billing dashboard", error)
    }, [error])

    return (
        <div className="flex h-[80vh] w-full flex-col items-center justify-center">
            <Card className="mx-auto w-full max-w-md border-destructive/20 shadow-lg">
                <CardHeader className="space-y-2 text-center">
                    <div className="mx-auto mb-2 flex h-16 w-16 items-center justify-center rounded-full bg-destructive/10 p-3 text-destructive">
                        <AlertCircle className="h-8 w-8" />
                    </div>
                    <CardTitle className="text-2xl text-destructive">Billing Error</CardTitle>
                    <CardDescription className="text-base text-muted-foreground">
                        We encountered an issue loading your subscription details.
                    </CardDescription>
                </CardHeader>
                <CardContent>
                    <Alert variant="destructive" className="bg-destructive/5">
                        <AlertTitle>Details</AlertTitle>
                        <AlertDescription className="mt-2 text-sm break-words whitespace-pre-wrap">
                            {error.message ||
                                "An unexpected error occurred while communicating with the payment provider."}
                        </AlertDescription>
                    </Alert>
                </CardContent>
                <CardFooter className="flex flex-col space-y-3 pt-6">
                    <Button onClick={() => retry()} className="w-full gap-2 font-semibold" size="lg">
                        <RefreshCcw className="h-4 w-4" />
                        Try Again
                    </Button>
                    <Button asChild variant="outline" className="w-full gap-2">
                        <Link href="/dashboard/alias">
                            <ArrowLeft className="h-4 w-4" />
                            Return to Dashboard
                        </Link>
                    </Button>
                    <p className="pt-2 text-center text-sm text-muted-foreground">
                        If the problem persists, please contact support. You will not be charged for failed load
                        attempts.
                    </p>
                </CardFooter>
            </Card>
        </div>
    )
}
