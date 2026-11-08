/**
 * The public v1 API speaks snake_case; services and server actions take
 * camelCase. These helpers translate at the route boundary so a wire schema
 * can reuse an internal schema's field validators instead of restating them:
 *
 *     const fields = { encryptedName: z.string(), mimeType: z.string() }
 *     const wire = z.object(snakeKeys(fields)).transform(camelKeys)
 *     // accepts { encrypted_name, mime_type }, outputs { encryptedName, mimeType }
 *
 * Both helpers are shallow: nested objects carry their own transform, so each
 * level of a request body stays explicit. Keys must round-trip
 * (camel → snake → camel), which holds for every key without consecutive
 * capitals; the types fail to line up with the service input otherwise.
 */

type SnakeCase<S extends string> = S extends `${infer Head}${infer Tail}`
    ? `${Head extends Lowercase<Head> ? Head : `_${Lowercase<Head>}`}${SnakeCase<Tail>}`
    : S

type CamelCase<S extends string> = S extends `${infer Head}_${infer Next}${infer Tail}`
    ? `${Head}${Uppercase<Next>}${CamelCase<Tail>}`
    : S

export type SnakeKeys<T> = { [K in keyof T as K extends string ? SnakeCase<K> : K]: T[K] }
export type CamelKeys<T> = { [K in keyof T as K extends string ? CamelCase<K> : K]: T[K] }

export function toSnakeCase(key: string): string {
    return key.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`)
}

function toCamelCase(key: string): string {
    return key.replace(/_([a-z0-9])/g, (_, next: string) => next.toUpperCase())
}

/** A record (a schema shape, or a response object) with its keys renamed to snake_case. */
export function snakeKeys<T extends Record<string, unknown>>(shape: T): SnakeKeys<T> {
    return Object.fromEntries(Object.entries(shape).map(([key, value]) => [toSnakeCase(key), value])) as SnakeKeys<T>
}

/** A parsed wire object with its keys renamed to camelCase. */
export function camelKeys<T extends Record<string, unknown>>(value: T): CamelKeys<T> {
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [toCamelCase(key), entry])) as CamelKeys<T>
}
