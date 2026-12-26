import { notFound } from "next/navigation"

import { requireAdminPage } from "@/lib/auth/page-guard"
import { getAdminDropDetail } from "@/lib/data/admin/content"

import { DropDetailClient } from "./drop-detail-client"

interface DropDetailPageProps {
    params: Promise<{ dropId: string }>
}

export default async function DropDetailPage({ params }: DropDetailPageProps) {
    await requireAdminPage()

    const { dropId } = await params
    const drop = await getAdminDropDetail(dropId)

    if (!drop) {
        notFound()
    }

    return <DropDetailClient drop={drop} />
}
