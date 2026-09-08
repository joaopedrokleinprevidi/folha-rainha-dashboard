-- CreateEnum
CREATE TYPE "PlatformWriteResource" AS ENUM ('PRODUCT', 'VARIANT');

-- CreateEnum
CREATE TYPE "PlatformWriteStatus" AS ENUM ('PENDING', 'APPLIED', 'UNVERIFIED', 'REJECTED', 'BLOCKED');

-- CreateTable
CREATE TABLE "platform_writes" (
    "id" TEXT NOT NULL,
    "storeId" TEXT NOT NULL,
    "userId" TEXT,
    "resource" "PlatformWriteResource" NOT NULL,
    "externalId" TEXT NOT NULL,
    "patch" JSONB NOT NULL,
    "previousValues" JSONB,
    "status" "PlatformWriteStatus" NOT NULL DEFAULT 'PENDING',
    "responseStatus" INTEGER,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "platform_writes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "platform_writes_storeId_createdAt_idx" ON "platform_writes"("storeId", "createdAt");

-- CreateIndex
CREATE INDEX "platform_writes_storeId_resource_externalId_idx" ON "platform_writes"("storeId", "resource", "externalId");

-- AddForeignKey
ALTER TABLE "platform_writes" ADD CONSTRAINT "platform_writes_storeId_fkey" FOREIGN KEY ("storeId") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "platform_writes" ADD CONSTRAINT "platform_writes_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
