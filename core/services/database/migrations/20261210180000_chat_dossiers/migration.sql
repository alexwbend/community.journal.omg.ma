-- CreateTable
CREATE TABLE "ChatDossier" (
    "id" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "hints" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ChatDossier_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChatDossierSource" (
    "id" TEXT NOT NULL,
    "dossierId" TEXT NOT NULL,
    "language" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "eId" TEXT,
    "label" TEXT,
    "title" TEXT,
    "date" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ChatDossierSource_pkey" PRIMARY KEY ("id")
);

-- AlterTable
ALTER TABLE "ChatConversation" ADD COLUMN "dossierId" TEXT;

-- CreateIndex
CREATE INDEX "ChatDossier_subject_updatedAt_idx" ON "ChatDossier"("subject", "updatedAt");

-- CreateIndex
CREATE INDEX "ChatDossierSource_dossierId_createdAt_idx" ON "ChatDossierSource"("dossierId", "createdAt");

-- CreateIndex
CREATE INDEX "ChatConversation_dossierId_updatedAt_idx" ON "ChatConversation"("dossierId", "updatedAt");

-- AddForeignKey
ALTER TABLE "ChatConversation" ADD CONSTRAINT "ChatConversation_dossierId_fkey" FOREIGN KEY ("dossierId") REFERENCES "ChatDossier"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChatDossierSource" ADD CONSTRAINT "ChatDossierSource_dossierId_fkey" FOREIGN KEY ("dossierId") REFERENCES "ChatDossier"("id") ON DELETE CASCADE ON UPDATE CASCADE;
