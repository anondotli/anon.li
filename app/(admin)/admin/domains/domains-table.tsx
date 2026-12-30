"use client"

import { DataTable, type Column } from "@/components/admin/data-table"
import { UserLink } from "@/components/admin/entity-link"
import { RelativeTime } from "@/components/admin/relative-time"
import { VerificationBadge, DomainVerificationStatus } from "@/components/admin/verification-badge"

interface DomainWithUser {
    id: string
    domain: string
    verified: boolean
    ownershipVerified: boolean
    mxVerified: boolean
    spfVerified: boolean
    dkimVerified: boolean
    catchAll: boolean
    scheduledForRemovalAt: Date | null
    createdAt: Date
    user: { id: string; email: string; name: string | null } | null
    aliasCount: number
}

interface DomainsTableProps {
    domains: DomainWithUser[]
    total: number
    page: number
    totalPages: number
    search: string
    filter: string
}

export function DomainsTable({ domains, total, page, totalPages, search, filter }: DomainsTableProps) {
    const columns: Column<DomainWithUser>[] = [
        {
            header: "Domain",
            accessor: (row) => <span className="font-mono text-sm">{row.domain}</span>,
        },
        {
            header: "Status",
            accessor: (row) => (
                <div className="flex flex-wrap gap-1">
                    <VerificationBadge verified={row.verified} size="sm" />
                    {row.catchAll && <span className="rounded border px-2 py-0.5 text-xs">Catch-all</span>}
                    {row.scheduledForRemovalAt && (
                        <span className="rounded border border-destructive px-2 py-0.5 text-xs text-destructive">
                            Scheduled
                        </span>
                    )}
                </div>
            ),
        },
        {
            header: "Verification",
            accessor: (row) => <DomainVerificationStatus domain={row} compact />,
        },
        {
            header: "Owner",
            accessor: (row) => <UserLink user={row.user} />,
        },
        {
            header: "Aliases",
            accessor: (row) => row.aliasCount,
        },
        {
            header: "Created",
            accessor: (row) => <RelativeTime date={row.createdAt} />,
        },
    ]

    const filterOptions = [
        { value: "all", label: "All Domains" },
        { value: "verified", label: "Verified" },
        { value: "unverified", label: "Unverified" },
        { value: "catchall", label: "Catch-all" },
        { value: "scheduled", label: "Scheduled removal" },
    ]

    return (
        <DataTable
            data={domains}
            columns={columns}
            total={total}
            page={page}
            totalPages={totalPages}
            basePath="/admin/domains"
            search={search}
            filter={filter}
            filterOptions={filterOptions}
            getRowHref={(row) => `/admin/domains/${row.id}`}
            searchPlaceholder="Search domains..."
            emptyMessage="No domains found"
            rowKey={(row) => row.id}
        />
    )
}
