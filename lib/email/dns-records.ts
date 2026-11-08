/**
 * The DNS records a custom domain needs to receive and send anon.li mail. The
 * dashboard shows them, the v1 API returns them, and the verifiers check for
 * them, all from these values.
 */

export const MX_HOST = "mx.anon.li"
export const MX_PRIORITY = 10

/** The SPF mechanism the domain's SPF record must include. */
export const SPF_INCLUDE = "include:anon.li"
export const SPF_RECORD = `v=spf1 ${SPF_INCLUDE} ~all`

/** The root TXT record that proves the domain belongs to its owner. */
export function ownershipTxtValue(verificationToken: string): string {
    return `anon.li=${verificationToken}`
}

/** The DKIM record's name relative to the domain (`default._domainkey`). */
export function dkimRecordName(selector: string): string {
    return `${selector}._domainkey`
}

/** A PEM public key's base64 body: what a DKIM `p=` tag carries. */
export function dkimPublicKeyBody(publicKeyPem: string): string {
    return publicKeyPem
        .replace(/-----BEGIN PUBLIC KEY-----/g, "")
        .replace(/-----END PUBLIC KEY-----/g, "")
        .replace(/\s/g, "")
}

export function dkimTxtValue(publicKeyPem: string): string {
    return `v=DKIM1; k=rsa; p=${dkimPublicKeyBody(publicKeyPem)}`
}
