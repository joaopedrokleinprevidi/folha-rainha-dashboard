-- CreateEnum
CREATE TYPE "ExpenseCategory" AS ENUM ('PESSOAS', 'FERRAMENTAS', 'INSUMOS', 'MARKETING', 'EQUIPAMENTO', 'IMPOSTOS', 'FRETE_ENVIO', 'COMPRA_MERCADORIA', 'FRETE_COMPRA', 'OUTROS');

-- CreateEnum
CREATE TYPE "ExpenseRecurrence" AS ENUM ('ONE_OFF', 'MONTHLY');

-- CreateEnum
CREATE TYPE "ExpenseSource" AS ENUM ('MANUAL', 'META_ADS');

-- CreateEnum
CREATE TYPE "CapitalDirection" AS ENUM ('CONTRIBUTION', 'WITHDRAWAL');

-- CreateEnum
CREATE TYPE "CostRuleScope" AS ENUM ('STORE', 'CATEGORY', 'PRODUCT', 'VARIANT');

-- CreateEnum
CREATE TYPE "CostRuleBasis" AS ENUM ('PER_UNIT', 'PERCENT_OF_PRICE');

-- AlterTable
ALTER TABLE "stores" ADD COLUMN     "ownerMonthlySalary" DECIMAL(12,2);

-- CreateTable
CREATE TABLE "expenses" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "category" "ExpenseCategory" NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "recurrence" "ExpenseRecurrence" NOT NULL DEFAULT 'ONE_OFF',
    "competenceMonth" DATE,
    "startsOn" DATE,
    "endsOn" DATE,
    "recognitionMonths" INTEGER NOT NULL DEFAULT 1,
    "paidOn" DATE,
    "installmentGroup" TEXT,
    "installmentIndex" INTEGER,
    "installmentCount" INTEGER,
    "source" "ExpenseSource" NOT NULL DEFAULT 'MANUAL',
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "expenses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "capital_movements" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "direction" "CapitalDirection" NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "occurredOn" DATE NOT NULL,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "capital_movements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cost_rules" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "scope" "CostRuleScope" NOT NULL,
    "categoryName" TEXT,
    "productId" TEXT,
    "variantId" TEXT,
    "basis" "CostRuleBasis" NOT NULL,
    "value" DECIMAL(12,3) NOT NULL,
    "startsOn" DATE,
    "endsOn" DATE,
    "priority" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "cost_rules_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "expenses_storeId_competenceMonth_idx" ON "expenses"("storeId", "competenceMonth");

-- CreateIndex
CREATE INDEX "expenses_storeId_paidOn_idx" ON "expenses"("storeId", "paidOn");

-- CreateIndex
CREATE INDEX "expenses_storeId_installmentGroup_idx" ON "expenses"("storeId", "installmentGroup");

-- CreateIndex
CREATE INDEX "capital_movements_storeId_occurredOn_idx" ON "capital_movements"("storeId", "occurredOn");

-- CreateIndex
CREATE INDEX "cost_rules_storeId_isActive_idx" ON "cost_rules"("storeId", "isActive");

-- CreateIndex
CREATE INDEX "cost_rules_storeId_scope_idx" ON "cost_rules"("storeId", "scope");

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "capital_movements" ADD CONSTRAINT "capital_movements_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cost_rules" ADD CONSTRAINT "cost_rules_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cost_rules" ADD CONSTRAINT "cost_rules_productId_fkey" FOREIGN KEY ("productId") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cost_rules" ADD CONSTRAINT "cost_rules_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "product_variants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
