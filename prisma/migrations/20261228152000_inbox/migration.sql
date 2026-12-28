-- AlterTable
ALTER TABLE "Conversation" ADD COLUMN     "remoteJid" TEXT;

-- CreateTable
CREATE TABLE "WolfConfig" (
    "projectId" TEXT NOT NULL,
    "credential" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WolfConfig_pkey" PRIMARY KEY ("projectId")
);

-- CreateTable
CREATE TABLE "ChannelReceipt" (
    "instanceId" TEXT NOT NULL,
    "remoteId" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ChannelReceipt_pkey" PRIMARY KEY ("instanceId","remoteId")
);

-- AddForeignKey
ALTER TABLE "WolfConfig" ADD CONSTRAINT "WolfConfig_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
