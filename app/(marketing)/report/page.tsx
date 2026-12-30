import type { Metadata } from "next"

import { ReportAbuseFormClient } from "@/components/shared/report-abuse-form-client"
import { buildOpenGraph } from "@/config/open-graph"

import { ReportStatusForm } from "./report-status-form"

export const metadata: Metadata = {
    title: "Report Abuse",
    description: "Report abusive content or misuse of anon.li services. Help us keep the platform safe.",
    openGraph: buildOpenGraph({
        title: "Report Abuse",
        description: "Report abusive content or misuse of anon.li services.",
        url: "https://anon.li/report",
    }),
}

export default function ReportAbusePage() {
    return (
        <div className="container max-w-4xl space-y-12 py-16 md:py-24">
            {/* Hero */}
            <section className="space-y-6 text-center">
                <h1 className="font-serif text-4xl font-medium tracking-tight md:text-5xl lg:text-6xl">Report Abuse</h1>
                <p className="mx-auto max-w-2xl text-lg leading-relaxed text-muted-foreground">
                    Help us maintain a safe environment. If you&apos;ve encountered content that violates our terms of
                    service or applicable laws, please let us know.
                </p>
                <p className="text-sm text-muted-foreground">
                    Already filed a report?{" "}
                    <a href="#report-status" className="text-primary hover:underline">
                        Check its status
                    </a>
                </p>
            </section>

            {/* Form */}
            <ReportAbuseFormClient />

            {/* Status lookup */}
            <section id="report-status" className="scroll-mt-24 space-y-4 pt-8">
                <div className="space-y-2 text-center">
                    <h2 className="text-xl font-medium">Check the status of a report</h2>
                    <p className="mx-auto max-w-xl text-sm text-muted-foreground">
                        Enter the tracking token you got when you filed the report. If you left your email address, the
                        token is also in our confirmation email.
                    </p>
                </div>
                <ReportStatusForm />
            </section>

            {/* Additional Info */}
            <section className="space-y-4 pt-8 text-center">
                <h2 className="text-xl font-medium">What happens next?</h2>
                <div className="mx-auto max-w-xl space-y-2 text-sm text-muted-foreground">
                    <p>
                        Our team reviews all reports within 24-48 hours. If the content violates our policies,
                        we&apos;ll take appropriate action, which may include removing content or suspending accounts.
                    </p>
                    <p>
                        For urgent matters or legal requests, please contact us directly at{" "}
                        <a href="mailto:abuse@anon.li" className="text-primary hover:underline">
                            abuse@anon.li
                        </a>
                    </p>
                </div>
            </section>
        </div>
    )
}
