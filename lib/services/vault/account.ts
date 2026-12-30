import "server-only"

import { ConflictError, NotFoundError, UnauthorizedError } from "@/lib/errors"
import { prisma } from "@/lib/prisma"
import {
    createFakeAuthSalt,
    getCredentialAccount,
    hashCredentialSecret,
    normalizeEmail,
    verifyCredentialSecret,
    VAULT_KDF_VERSION,
} from "@/lib/vault/server"

/**
 * The account-level vault: the password-derived vault key (wrapped by the
 * password), its KDF salts, and the identity keypair used for team E2EE. The
 * server stores only salts, wrapped keys, and public keys — never a key it can
 * use to decrypt.
 */

const VAULT_NOT_CONFIGURED = "Vault security is not configured"

/** Public KDF parameters for an email. Unknown emails get a deterministic fake salt (no enumeration). */
export async function getBootstrapSalt(email: string): Promise<{ authSalt: string; kdfVersion: number }> {
    const normalized = normalizeEmail(email)
    const user = await prisma.user.findUnique({
        where: { email: normalized },
        select: { security: { select: { authSalt: true, kdfVersion: true } } },
    })
    return {
        authSalt: user?.security?.authSalt ?? createFakeAuthSalt(normalized),
        kdfVersion: user?.security?.kdfVersion ?? VAULT_KDF_VERSION,
    }
}

/** What the client needs to unlock the vault: salts and the password-wrapped vault key. */
export async function getUnlockMaterials(userId: string) {
    const security = await prisma.userSecurity.findUnique({
        where: { userId },
        select: {
            id: true,
            authSalt: true,
            vaultSalt: true,
            passwordWrappedVaultKey: true,
            vaultGeneration: true,
            kdfVersion: true,
        },
    })
    if (!security) throw new NotFoundError(VAULT_NOT_CONFIGURED)
    const { id, ...materials } = security
    return { vaultId: id, ...materials }
}

/**
 * Unlock materials for a client without a browser session (a personal API
 * key): it must prove the vault password with its derived auth secret first.
 */
export async function unlockWithAuthSecret(userId: string, authSecret: string) {
    const materials = await getUnlockMaterials(userId)
    if (!(await verifyCredentialSecret(userId, authSecret))) throw new UnauthorizedError("Incorrect vault password")
    return materials
}

/** Whether the account still needs a vault password (and whether it has a password login). */
export async function getMigrationStatus(userId: string) {
    const [credentialAccount, security] = await Promise.all([
        getCredentialAccount(userId),
        prisma.userSecurity.findUnique({ where: { userId }, select: { id: true, vaultGeneration: true } }),
    ])
    return {
        vaultAvailable: true,
        needsPassword: !security,
        hasPassword: Boolean(credentialAccount),
        hasVault: Boolean(security),
        vaultId: security?.id ?? null,
        vaultGeneration: security?.vaultGeneration ?? null,
    }
}

interface VaultSetupInput {
    /** Required when the account already has a password login. */
    currentPassword?: string
    authSecret: string
    authSalt: string
    vaultSalt: string
    passwordWrappedVaultKey: string
}

/**
 * Create the account's vault and set its vault password, which also becomes
 * (or replaces) the account's password login, in one transaction.
 */
export async function setupVault(userId: string, input: VaultSetupInput) {
    const existing = await prisma.userSecurity.findUnique({ where: { userId }, select: { id: true } })
    if (existing) {
        // Distinct code so a client retrying after a lost success response can
        // finish instead of dead-ending on a generic conflict.
        throw new ConflictError("Vault security is already configured", "VAULT_ALREADY_CONFIGURED")
    }

    const credentialAccount = await getCredentialAccount(userId)
    if (credentialAccount?.password) {
        if (!input.currentPassword) throw new UnauthorizedError("Current password is required")
        // Name the field: the form also has new vault password inputs.
        if (!(await verifyCredentialSecret(userId, input.currentPassword))) {
            throw new UnauthorizedError("Current password is incorrect")
        }
    } else if (input.currentPassword) {
        throw new ConflictError("Password login is not configured for this account")
    }

    const passwordHash = await hashCredentialSecret(input.authSecret)
    const security = await prisma.$transaction(async (tx) => {
        if (credentialAccount) {
            await tx.account.update({ where: { id: credentialAccount.id }, data: { password: passwordHash } })
        } else {
            await tx.account.create({
                data: { userId, accountId: userId, providerId: "credential", password: passwordHash },
            })
        }
        return tx.userSecurity.create({
            data: {
                userId,
                authSalt: input.authSalt,
                vaultSalt: input.vaultSalt,
                passwordWrappedVaultKey: input.passwordWrappedVaultKey,
                kdfVersion: VAULT_KDF_VERSION,
            },
            select: { id: true, vaultGeneration: true },
        })
    })
    return { ok: true, vaultId: security.id, vaultGeneration: security.vaultGeneration }
}

interface VaultPasswordChangeInput {
    currentAuthSecret: string
    newAuthSecret: string
    newAuthSalt: string
    newVaultSalt: string
    newPasswordWrappedVaultKey: string
    revokeOtherSessions: boolean
}

/**
 * Change the vault password: re-wraps the (unchanged) vault key client-side,
 * bumps the vault generation so stale clients re-sync, and optionally signs
 * out every other session.
 */
export async function changeVaultPassword(userId: string, currentSessionId: string, input: VaultPasswordChangeInput) {
    const [security, credentialAccount] = await Promise.all([
        prisma.userSecurity.findUnique({ where: { userId }, select: { id: true } }),
        getCredentialAccount(userId),
    ])
    if (!security || !credentialAccount?.password) throw new NotFoundError(VAULT_NOT_CONFIGURED)
    if (!(await verifyCredentialSecret(userId, input.currentAuthSecret))) {
        throw new UnauthorizedError("Incorrect password")
    }

    const passwordHash = await hashCredentialSecret(input.newAuthSecret)
    const updated = await prisma.$transaction(async (tx) => {
        await tx.account.update({ where: { id: credentialAccount.id }, data: { password: passwordHash } })
        const next = await tx.userSecurity.update({
            where: { userId },
            data: {
                authSalt: input.newAuthSalt,
                vaultSalt: input.newVaultSalt,
                passwordWrappedVaultKey: input.newPasswordWrappedVaultKey,
                passwordSetAt: new Date(),
                vaultGeneration: { increment: 1 },
            },
            select: { id: true, vaultGeneration: true },
        })
        if (input.revokeOtherSessions) {
            await tx.session.deleteMany({ where: { userId, id: { not: currentSessionId } } })
        }
        return next
    })
    return { vaultId: updated.id, vaultGeneration: updated.vaultGeneration }
}

/** The caller's identity keypair material; fields are null until provisioned. */
export async function getIdentityKeys(userId: string) {
    const security = await prisma.userSecurity.findUnique({
        where: { userId },
        select: { identityPublicKey: true, wrappedIdentityPrivateKey: true, identityKeyGeneration: true },
    })
    if (!security) throw new NotFoundError(VAULT_NOT_CONFIGURED)
    return security
}

interface IdentityPublishInput {
    identityPublicKey: string
    wrappedIdentityPrivateKey: string
    vaultId: string
    vaultGeneration: number
}

/**
 * Publish the caller's identity keypair (public key in the clear, private key
 * wrapped to their vault key), bound to their current vault identity.
 */
export async function publishIdentityKeys(userId: string, input: IdentityPublishInput) {
    const security = await prisma.userSecurity.findUnique({
        where: { userId },
        select: { id: true, vaultGeneration: true, identityPublicKey: true },
    })
    if (!security) throw new NotFoundError(VAULT_NOT_CONFIGURED)
    if (input.vaultId !== security.id) throw new ConflictError("Vault identity mismatch")
    if (input.vaultGeneration !== security.vaultGeneration) throw new ConflictError("Vault generation mismatch")

    await prisma.$transaction(async (tx) => {
        // Two tabs can both find no identity key and publish a pair each. The
        // first one stays: team keys may already be sealed to it.
        const { count } = await tx.userSecurity.updateMany({
            where: {
                userId,
                vaultGeneration: input.vaultGeneration,
                OR: [
                    { identityPublicKey: null },
                    { identityPublicKey: input.identityPublicKey },
                    { identityKeyGeneration: null },
                    { identityKeyGeneration: { not: input.vaultGeneration } },
                ],
            },
            data: {
                identityPublicKey: input.identityPublicKey,
                wrappedIdentityPrivateKey: input.wrappedIdentityPrivateKey,
                identityKeyGeneration: input.vaultGeneration,
            },
        })
        if (count === 0) throw new ConflictError("An identity key is already published")
        // A new public key means any team vault key sealed to the previous one
        // can never be opened again. Drop those grants atomically so the member
        // reappears as "pending" and an admin re-grants to the new key, instead
        // of being treated as already granted forever.
        if (security.identityPublicKey !== input.identityPublicKey) {
            await tx.organizationMemberKey.deleteMany({ where: { userId } })
        }
    })
    return { identityPublicKey: input.identityPublicKey, identityKeyGeneration: input.vaultGeneration }
}
