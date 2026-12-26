import { Suspense } from "react"

import { PageHeader } from "@/components/admin/page-header"
import { requireAdminPage } from "@/lib/auth/page-guard"
import { getAdminTakedowns } from "@/lib/data/admin/moderation"

import { TakedownsTable } from "./takedowns-table"

export default async function TakedownsPage({
    searchParams,
}: {
    searchParams: Promise<{ [key: string]: string | string[] | undefined }>
}) {
    await requireAdminPage()

    const params = await searchParams
    const { takedowns, total, page, totalPages, search, type } = await getAdminTakedowns(params)

    return (
        <div className="space-y-8">
            <PageHeader title="Takedowns" description="View and manage taken down drops, forms, and aliases." />

            <Suspense>
                <TakedownsTable
                    takedowns={takedowns}
                    total={total}
                    page={page}
                    totalPages={totalPages}
                    search={search}
                    type={type}
                />
            </Suspense>
        </div>
    )
}
