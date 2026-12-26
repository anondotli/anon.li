import { notFound } from "next/navigation"

import { requireAdminPage } from "@/lib/auth/page-guard"
import { getAdminUserDetail } from "@/lib/data/admin/users"

import { UserDetailClient } from "./user-detail-client"

interface UserDetailPageProps {
    params: Promise<{ userId: string }>
}

export default async function UserDetailPage({ params }: UserDetailPageProps) {
    await requireAdminPage()

    const { userId } = await params
    const user = await getAdminUserDetail(userId)

    if (!user) {
        notFound()
    }

    return <UserDetailClient user={user} />
}
