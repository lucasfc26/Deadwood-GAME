-- Purchases carry a delivery id until the store has its copy.
ALTER TABLE "PlayerInventory" ADD COLUMN "deliveryId" UUID;
CREATE UNIQUE INDEX "PlayerInventory_deliveryId_key" ON "PlayerInventory"("deliveryId");
-- What store accounts bought before this existed still has to reach the store.
UPDATE "PlayerInventory" i SET "deliveryId" = gen_random_uuid()
FROM "User" u WHERE u.id = i."userId" AND u."platformId" IS NOT NULL;
