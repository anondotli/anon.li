import "server-only"

import { PrismaPg } from "@prisma/adapter-pg"
import { PrismaClient } from "@prisma/client"

import { env } from "@/lib/env"
import { databaseSslOption } from "@/lib/infra/database-ssl"
import { createLogger } from "@/lib/logger"

const logger = createLogger("Database")

const prismaClientSingleton = () => {
    const DATABASE_URL = env.DATABASE_URL

    if (!DATABASE_URL) {
        throw new Error("DATABASE_URL is not set")
    }

    const adapter = new PrismaPg(
        {
            connectionString: DATABASE_URL,
            ssl: databaseSslOption(DATABASE_URL),
            max: 10,
            // Also limits how long a query waits for a free connection when all
            // are busy; the driver's default is to wait forever.
            connectionTimeoutMillis: 10_000,
            // Timestamps are stored in UTC without a zone, so NOW() in raw SQL
            // must not depend on the server's time zone.
            options: "-c TimeZone=UTC",
        },
        { onPoolError: (error) => logger.error("Idle database connection failed", error) },
    )

    return new PrismaClient({ adapter })
}

declare global {
    var prisma: undefined | ReturnType<typeof prismaClientSingleton>
}

export const prisma = globalThis.prisma ?? prismaClientSingleton()

if (process.env.NODE_ENV !== "production") {
    globalThis.prisma = prisma
}
