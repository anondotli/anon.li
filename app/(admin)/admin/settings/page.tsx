import { PageHeader } from "@/components/admin/page-header"
import { requireAdminPage } from "@/lib/auth/page-guard"

import { ReservedAliasesEditor } from "./reserved-aliases-editor"

export default async function SettingsPage() {
    await requireAdminPage()

    return (
        <div className="space-y-8">
            <PageHeader title="Settings" description="System configuration and reserved resources." />
            <ReservedAliasesEditor />
        </div>
    )
}
