import { z } from "zod"

/**
 * A database id (cuid, nanoid, or a similar opaque token). Server actions
 * receive whatever JSON the client sends, so ids are checked before they
 * reach Prisma, where an object such as `{ not: "x" }` would be read as a
 * filter matching many rows.
 */
export const EntityId = z
    .string({ error: "Invalid id" })
    .min(1, "Invalid id")
    .max(64, "Invalid id")
    .regex(/^[A-Za-z0-9_-]+$/, "Invalid id")

/** Action input that is just an id. */
export const entityIdInput = z.object({ id: EntityId })
