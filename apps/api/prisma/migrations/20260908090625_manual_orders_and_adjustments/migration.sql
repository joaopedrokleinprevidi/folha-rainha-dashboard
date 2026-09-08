-- CreateEnum
CREATE TYPE "OrderSource" AS ENUM ('PLATFORM', 'MANUAL');

-- CreateEnum
CREATE TYPE "OrderChannel" AS ENUM ('ONLINE_STORE', 'INSTAGRAM', 'WHATSAPP', 'IN_PERSON', 'MARKETPLACE', 'OTHER');

-- CreateEnum
CREATE TYPE "AdjustmentKind" AS ENUM ('EXTRA_COST', 'EXTRA_FEE', 'EXTRA_DISCOUNT', 'EXTRA_INCOME');

-- AlterTable
ALTER TABLE "orders" ADD COLUMN     "channel" "OrderChannel",
ADD COLUMN     "feeOverride" DECIMAL(12,2),
ADD COLUMN     "isOnDemand" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "notes" TEXT,
ADD COLUMN     "source" "OrderSource" NOT NULL DEFAULT 'PLATFORM';

-- CreateTable
CREATE TABLE "order_adjustments" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "productId" TEXT,
    "variantId" TEXT,
    "kind" "AdjustmentKind" NOT NULL,
    "description" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "order_adjustments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "order_adjustments_orderId_idx" ON "order_adjustments"("orderId");

-- CreateIndex
CREATE INDEX "order_adjustments_productId_idx" ON "order_adjustments"("productId");

-- AddForeignKey
ALTER TABLE "order_adjustments" ADD CONSTRAINT "order_adjustments_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_adjustments" ADD CONSTRAINT "order_adjustments_productId_fkey" FOREIGN KEY ("productId") REFERENCES "products"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_adjustments" ADD CONSTRAINT "order_adjustments_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "product_variants"("id") ON DELETE SET NULL ON UPDATE CASCADE;
