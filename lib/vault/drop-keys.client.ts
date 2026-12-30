import "client-only"

import { parseVaultData, WrappedDropKeyRecordSchema } from "@/lib/vault/client-schemas"

import { readVaultApiData } from "./api.client"
import { observeOrgKeyGeneration } from "./org-vault.client"

interface WrappedDropKeyRecord {
    dropId: string
    wrappedKey: string
    vaultGeneration: number
    // Set when the key is wrapped to a team's org vault key (org shared-E2EE):
    // the read path must unwrap with the org vault key, not the personal one.
    organizationId?: string | null
    orgKeyGeneration?: number | null
}

let wrappedDropKeysInflight: Promise<WrappedDropKeyRecord[]> | null = null

async function loadWrappedDropKeys(): Promise<WrappedDropKeyRecord[]> {
    const records = await readVaultApiData(
        "/api/vault/drop-keys",
        undefined,
        parseVaultData(WrappedDropKeyRecordSchema.array()),
    )
    // A newer org key generation here means the team key was rotated
    // elsewhere: drop any stale cached org key handle.
    for (const record of records) observeOrgKeyGeneration(record.organizationId, record.orgKeyGeneration)
    return records
}

/**
 * Every Drop key the user may read. Concurrent calls share one request, but the
 * list is never kept: uploads, teammates and team key rotations all change it,
 * and a Drop missing from a stale list looks like lost data. Rejects when the
 * request fails, so callers can tell an error from a missing key.
 */
export function fetchWrappedDropKeys(): Promise<WrappedDropKeyRecord[]> {
    wrappedDropKeysInflight ??= loadWrappedDropKeys().finally(() => {
        wrappedDropKeysInflight = null
    })
    return wrappedDropKeysInflight
}
