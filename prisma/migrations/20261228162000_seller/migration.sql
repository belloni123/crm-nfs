-- AlterTable
ALTER TABLE "Conversation" ADD COLUMN     "sellerOptOut" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "sellerPaused" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "SellerSource" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "url" TEXT,
    "body" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SellerSource_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SellerPolicy" (
    "projectId" TEXT NOT NULL,
    "channelId" TEXT,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "dailyLimit" INTEGER NOT NULL DEFAULT 20,
    "version" INTEGER NOT NULL DEFAULT 1,
    "tested" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SellerPolicy_pkey" PRIMARY KEY ("projectId")
);

-- CreateTable
CREATE TABLE "SellerRun" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "conversationId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status" TEXT NOT NULL,
    "source" TEXT,

    CONSTRAINT "SellerRun_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SellerSource_projectId_active_idx" ON "SellerSource"("projectId", "active");

-- CreateIndex
CREATE UNIQUE INDEX "SellerRun_eventId_key" ON "SellerRun"("eventId");

-- CreateIndex
CREATE INDEX "SellerRun_projectId_createdAt_idx" ON "SellerRun"("projectId", "createdAt");

-- AddForeignKey
ALTER TABLE "SellerSource" ADD CONSTRAINT "SellerSource_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SellerPolicy" ADD CONSTRAINT "SellerPolicy_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SellerRun" ADD CONSTRAINT "SellerRun_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
