-- CreateTable
CREATE TABLE "RegulatorDocument" (
    "portal" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "section" TEXT,
    "date" TIMESTAMP(3),
    "url" TEXT NOT NULL,
    "hash" TEXT NOT NULL,
    "seenAt" TIMESTAMP(3) NOT NULL,
    "change" JSONB,
    "changedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RegulatorDocument_pkey" PRIMARY KEY ("portal","id")
);

-- CreateIndex
CREATE INDEX "RegulatorDocument_portal_seenAt_idx" ON "RegulatorDocument"("portal", "seenAt");
