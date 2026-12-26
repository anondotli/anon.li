import { Suspense } from "react"

import { PageHeader } from "@/components/admin/page-header"
import { ReportTable } from "@/components/admin/report-table"
import { requireAdminPage } from "@/lib/auth/page-guard"
import { getAdminReports } from "@/lib/data/admin/moderation"

interface ReportsPageProps {
    searchParams: Promise<{ status?: string; page?: string; type?: string; search?: string }>
}

export default async function ReportsPage({ searchParams }: ReportsPageProps) {
    await requireAdminPage()

    const params = await searchParams
    const { reports, total, page, totalPages, status, serviceType, search } = await getAdminReports(params)

    return (
        <div className="space-y-6">
            <PageHeader title="Abuse Reports" description="Review and process abuse reports." />

            <Suspense>
                <ReportTable
                    reports={reports}
                    total={total}
                    page={page}
                    totalPages={totalPages}
                    status={status}
                    serviceType={serviceType}
                    search={search}
                />
            </Suspense>
        </div>
    )
}
