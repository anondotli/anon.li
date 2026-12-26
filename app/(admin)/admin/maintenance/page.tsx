import { redirect } from "next/navigation"

import { requireAdminPage } from "@/lib/auth/page-guard"

export default async function MaintenancePage() {
    await requireAdminPage()

    redirect("/admin/maintenance/storage")
}
