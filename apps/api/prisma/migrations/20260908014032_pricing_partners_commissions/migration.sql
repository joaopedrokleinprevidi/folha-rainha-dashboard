-- CreateEnum
CREATE TYPE "CouponType" AS ENUM ('PERCENTAGE', 'ABSOLUTE', 'SHIPPING', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "PaymentMethodKind" AS ENUM ('PIX', 'CREDIT_CARD', 'DEBIT_CARD', 'BOLETO', 'WALLET', 'BANK_TRANSFER', 'CASH', 'OTHER');

-- CreateEnum
CREATE TYPE "CommissionBasis" AS ENUM ('COUPON_DISCOUNT', 'ITEMS_SUBTOTAL', 'ORDER_NET_REVENUE');

-- CreateEnum
CREATE TYPE "CommissionStatus" AS ENUM ('PENDING', 'APPROVED', 'PAID', 'CANCELLED');

-- AlterTable
ALTER TABLE "orders" ADD COLUMN     "cardBrand" TEXT,
ADD COLUMN     "discountCoupon" DECIMAL(12,2) NOT NULL DEFAULT 0,
ADD COLUMN     "discountGateway" DECIMAL(12,2) NOT NULL DEFAULT 0,
ADD COLUMN     "installments" INTEGER,
ADD COLUMN     "paymentMethodKind" "PaymentMethodKind" NOT NULL DEFAULT 'OTHER';

-- AlterTable
ALTER TABLE "stores" ADD COLUMN     "deadStockDays" INTEGER NOT NULL DEFAULT 90,
ADD COLUMN     "monthlyRevenueGoal" DECIMAL(12,2),
ADD COLUMN     "shippingIsPassThrough" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE "partners" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "handle" TEXT,
    "email" TEXT,
    "phone" TEXT,
    "document" TEXT,
    "notes" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "defaultCommissionPercent" DECIMAL(5,2),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "partners_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "coupons" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "externalId" TEXT,
    "code" TEXT NOT NULL,
    "type" "CouponType" NOT NULL DEFAULT 'PERCENTAGE',
    "value" DECIMAL(12,2) NOT NULL,
    "isValid" BOOLEAN NOT NULL DEFAULT true,
    "maxUses" INTEGER,
    "platformUsedCount" INTEGER,
    "startsAt" TIMESTAMP(3),
    "endsAt" TIMESTAMP(3),
    "minPrice" DECIMAL(12,2),
    "partnerId" TEXT,
    "commissionBasis" "CommissionBasis" NOT NULL DEFAULT 'COUPON_DISCOUNT',
    "commissionPercent" DECIMAL(5,2),
    "externalCreatedAt" TIMESTAMP(3),
    "externalUpdatedAt" TIMESTAMP(3),
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "coupons_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_coupons" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "couponId" TEXT,
    "code" TEXT NOT NULL,
    "discountAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "order_coupons_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "commission_entries" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "couponId" TEXT NOT NULL,
    "partnerId" TEXT NOT NULL,
    "basis" "CommissionBasis" NOT NULL,
    "basisAmount" DECIMAL(12,2) NOT NULL,
    "ratePercent" DECIMAL(5,2) NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "status" "CommissionStatus" NOT NULL DEFAULT 'PENDING',
    "period" TEXT NOT NULL,
    "paidAt" TIMESTAMP(3),
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "commission_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_fee_rules" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "gateway" TEXT,
    "method" "PaymentMethodKind" NOT NULL,
    "cardBrand" TEXT,
    "installmentsMin" INTEGER,
    "installmentsMax" INTEGER,
    "percentFee" DECIMAL(6,3) NOT NULL DEFAULT 0,
    "fixedFee" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "priority" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "payment_fee_rules_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "partners_storeId_name_idx" ON "partners"("storeId", "name");

-- CreateIndex
CREATE INDEX "coupons_storeId_partnerId_idx" ON "coupons"("storeId", "partnerId");

-- CreateIndex
CREATE UNIQUE INDEX "coupons_storeId_code_key" ON "coupons"("storeId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "coupons_storeId_externalId_key" ON "coupons"("storeId", "externalId");

-- CreateIndex
CREATE INDEX "order_coupons_couponId_idx" ON "order_coupons"("couponId");

-- CreateIndex
CREATE UNIQUE INDEX "order_coupons_orderId_code_key" ON "order_coupons"("orderId", "code");

-- CreateIndex
CREATE INDEX "commission_entries_storeId_period_partnerId_idx" ON "commission_entries"("storeId", "period", "partnerId");

-- CreateIndex
CREATE INDEX "commission_entries_storeId_status_idx" ON "commission_entries"("storeId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "commission_entries_orderId_couponId_key" ON "commission_entries"("orderId", "couponId");

-- CreateIndex
CREATE INDEX "payment_fee_rules_storeId_method_isActive_idx" ON "payment_fee_rules"("storeId", "method", "isActive");

-- AddForeignKey
ALTER TABLE "partners" ADD CONSTRAINT "partners_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coupons" ADD CONSTRAINT "coupons_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "coupons" ADD CONSTRAINT "coupons_partnerId_fkey" FOREIGN KEY ("partnerId") REFERENCES "partners"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_coupons" ADD CONSTRAINT "order_coupons_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_coupons" ADD CONSTRAINT "order_coupons_couponId_fkey" FOREIGN KEY ("couponId") REFERENCES "coupons"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commission_entries" ADD CONSTRAINT "commission_entries_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commission_entries" ADD CONSTRAINT "commission_entries_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commission_entries" ADD CONSTRAINT "commission_entries_couponId_fkey" FOREIGN KEY ("couponId") REFERENCES "coupons"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commission_entries" ADD CONSTRAINT "commission_entries_partnerId_fkey" FOREIGN KEY ("partnerId") REFERENCES "partners"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_fee_rules" ADD CONSTRAINT "payment_fee_rules_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE CASCADE;
