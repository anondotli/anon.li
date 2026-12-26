import { redirect } from "next/navigation"

import { requireDashboardSession } from "@/lib/auth/page-guard"

import { CryptoSuccessContent } from "./crypto-success-content"

interface PageProps {
    searchParams: Promise<{ orderId?: string }>
}

export default async function CryptoSuccessPage({ searchParams }: PageProps) {
    await requireDashboardSession()

    const { orderId } = await searchParams
    if (!orderId) redirect("/dashboard/billing")

    return <CryptoSuccessContent orderId={orderId} />
}
