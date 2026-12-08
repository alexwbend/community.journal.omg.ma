-- CreateTable
CREATE TABLE "ProcurementDocument" (
    "name" TEXT NOT NULL,
    "language" TEXT NOT NULL,
    "section" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "hash" TEXT NOT NULL,
    "seenAt" TIMESTAMP(3) NOT NULL,
    "change" JSONB,
    "changedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProcurementDocument_pkey" PRIMARY KEY ("name","language")
);

-- CreateIndex
CREATE INDEX "ProcurementDocument_section_position_idx" ON "ProcurementDocument"("section", "position");
