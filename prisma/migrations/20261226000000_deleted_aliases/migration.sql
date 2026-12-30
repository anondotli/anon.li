-- Remember which addresses on anon.li's shared domains were deleted, so nobody
-- but the former owner can create them again and receive mail meant for that
-- owner. Holds a keyed hash of the address, never the address itself. Addresses
-- deleted before this table existed are not covered.
CREATE TABLE "deleted_aliases" (
    "address_hash" TEXT NOT NULL,
    "former_user_id" TEXT,
    "former_organization_id" TEXT,
    "deleted_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "deleted_aliases_pkey" PRIMARY KEY ("address_hash")
);

-- CreateIndex
CREATE INDEX "deleted_aliases_former_user_id_idx" ON "deleted_aliases"("former_user_id");

-- CreateIndex
CREATE INDEX "deleted_aliases_former_organization_id_idx" ON "deleted_aliases"("former_organization_id");

-- AddForeignKey
ALTER TABLE "deleted_aliases" ADD CONSTRAINT "deleted_aliases_former_user_id_fkey" FOREIGN KEY ("former_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "deleted_aliases" ADD CONSTRAINT "deleted_aliases_former_organization_id_fkey" FOREIGN KEY ("former_organization_id") REFERENCES "organizations"("id") ON DELETE SET NULL ON UPDATE CASCADE;
