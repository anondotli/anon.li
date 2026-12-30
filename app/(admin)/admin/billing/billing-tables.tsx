"use client"

import { DataTable, type Column } from "@/components/admin/data-table"
import { EntityLink, UserLink } from "@/components/admin/entity-link"
import { RelativeTime } from "@/components/admin/relative-time"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { CRYPTO_NEEDS_REVIEW_STATUS } from "@/lib/billing/crypto-payment-status"
import { formatDateTime } from "@/lib/format"

import { HeldCryptoPaymentAction } from "./held-crypto-payment-action"

interface SubscriptionRow {
    id: string
    provider: string
    providerSubscriptionId: string | null
    providerCustomerId: string | null
    providerPriceId: string | null
    product: string
    tier: string
    status: string
    seats: number
    organizationId: string | null
    currentPeriodStart: Date | null
    currentPeriodEnd: Date | null
    cancelAtPeriodEnd: boolean
    createdAt: Date
    user: { id: string; email: string; name: string | null } | null
    organization: { id: string; name: string; slug: string } | null
}

interface CryptoPaymentRow {
    id: string
    nowPaymentId: string
    invoiceId: string | null
    orderId: string
    payAmount: number
    payCurrency: string
    priceAmount: number
    priceCurrency: string
    actuallyPaid: number | null
    product: string
    tier: string
    status: string
    periodEnd: Date | null
    createdAt: Date
    user: { id: string; email: string; name: string | null }
}

interface BillingTablesProps {
    subscriptions: SubscriptionRow[]
    cryptoPayments: CryptoPaymentRow[]
    total: number
    page: number
    totalPages: number
    search: string
    status: string
}

function statusVariant(status: string) {
    return status === "active" || status === "trialing" || status === "finished" ? "default" : "outline"
}

export function BillingTables({
    subscriptions,
    cryptoPayments,
    total,
    page,
    totalPages,
    search,
    status,
}: BillingTablesProps) {
    const columns: Column<SubscriptionRow>[] = [
        {
            header: "Owner",
            accessor: (row) =>
                row.organization ? (
                    <div className="flex items-center gap-2">
                        <EntityLink type="organization" id={row.organization.id} label={row.organization.name} />
                        <Badge variant="outline" className="text-xs">
                            Team
                        </Badge>
                    </div>
                ) : (
                    <UserLink user={row.user} />
                ),
        },
        {
            header: "Plan",
            accessor: (row) => (
                <div>
                    <div className="font-medium capitalize">
                        {row.product} {row.tier}
                    </div>
                    <div className="text-xs text-muted-foreground">{row.provider}</div>
                </div>
            ),
        },
        {
            header: "Seats",
            accessor: (row) => (row.organizationId ? row.seats : <span className="text-muted-foreground">-</span>),
        },
        {
            header: "Status",
            accessor: (row) => (
                <div className="flex flex-wrap gap-1">
                    <Badge variant={statusVariant(row.status)}>{row.status}</Badge>
                    {row.cancelAtPeriodEnd && <Badge variant="outline">Canceling</Badge>}
                </div>
            ),
        },
        {
            header: "Period End",
            accessor: (row) =>
                row.currentPeriodEnd ? (
                    formatDateTime(row.currentPeriodEnd)
                ) : (
                    <span className="text-muted-foreground">None</span>
                ),
        },
        {
            header: "Provider ID",
            accessor: (row) =>
                row.providerSubscriptionId ? (
                    <code className="text-xs">{row.providerSubscriptionId}</code>
                ) : (
                    <span className="text-muted-foreground">-</span>
                ),
        },
        {
            header: "Created",
            accessor: (row) => <RelativeTime date={row.createdAt} />,
        },
    ]

    return (
        <div className="space-y-8">
            <DataTable
                data={subscriptions}
                columns={columns}
                total={total}
                page={page}
                totalPages={totalPages}
                basePath="/admin/billing"
                search={search}
                filter={status}
                filterKey="status"
                filterOptions={[
                    { value: "all", label: "All Statuses" },
                    { value: "active", label: "Active" },
                    { value: "trialing", label: "Trialing" },
                    { value: "past_due", label: "Past due" },
                    { value: "canceled", label: "Canceled" },
                    { value: "expired", label: "Expired" },
                ]}
                searchPlaceholder="Search user, subscription, customer, or price..."
                emptyMessage="No subscriptions found"
                rowKey={(row) => row.id}
            />

            <Card>
                <CardHeader>
                    <CardTitle>Recent Crypto Payments</CardTitle>
                    <CardDescription>
                        Payments held for review are always listed first, then the latest NOWPayments records.
                    </CardDescription>
                </CardHeader>
                <CardContent>
                    <Table>
                        <TableHeader>
                            <TableRow>
                                <TableHead>User</TableHead>
                                <TableHead>Plan</TableHead>
                                <TableHead>Amount</TableHead>
                                <TableHead>Status</TableHead>
                                <TableHead>Created</TableHead>
                                <TableHead />
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {cryptoPayments.map((payment) => (
                                <TableRow key={payment.id}>
                                    <TableCell>
                                        <UserLink user={payment.user} />
                                    </TableCell>
                                    <TableCell className="capitalize">
                                        {payment.product} {payment.tier}
                                    </TableCell>
                                    <TableCell>
                                        {payment.payAmount} {payment.payCurrency.toUpperCase()}
                                        {payment.actuallyPaid ? (
                                            <span className="text-muted-foreground">
                                                {" "}
                                                · paid {payment.actuallyPaid}
                                            </span>
                                        ) : null}
                                    </TableCell>
                                    <TableCell>
                                        <Badge variant={statusVariant(payment.status)}>{payment.status}</Badge>
                                    </TableCell>
                                    <TableCell>
                                        <RelativeTime date={payment.createdAt} />
                                    </TableCell>
                                    <TableCell>
                                        {payment.status === CRYPTO_NEEDS_REVIEW_STATUS && (
                                            <HeldCryptoPaymentAction paymentId={payment.id} />
                                        )}
                                    </TableCell>
                                </TableRow>
                            ))}
                            {cryptoPayments.length === 0 && (
                                <TableRow>
                                    <TableCell colSpan={6} className="py-8 text-center text-muted-foreground">
                                        No crypto payments found
                                    </TableCell>
                                </TableRow>
                            )}
                        </TableBody>
                    </Table>
                </CardContent>
            </Card>
        </div>
    )
}
