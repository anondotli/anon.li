import { Suspense } from "react"

import { PageHeader } from "@/components/admin/page-header"
import { requireAdminPage } from "@/lib/auth/page-guard"
import { getAdminApiKeys } from "@/lib/data/admin/aliases"

import { ApiKeysTable } from "./api-keys-table"

export default async function ApiKeysPage({
    searchParams,
}: {
    searchParams: Promise<{ [key: string]: string | string[] | undefined }>
}) {
    await requireAdminPage()

    const params = await searchParams
    const { apiKeys, total, page, totalPages, search, filter } = await getAdminApiKeys(params)

    return (
        <div className="space-y-8">
            <PageHeader title="API Keys" description="Manage API keys for programmatic access." />

            <Suspense>
                <ApiKeysTable
                    apiKeys={apiKeys}
                    total={total}
                    page={page}
                    totalPages={totalPages}
                    search={search}
                    filter={filter}
                />
            </Suspense>
        </div>
    )
}
