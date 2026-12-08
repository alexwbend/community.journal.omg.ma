-- CreateTable
CREATE TABLE "AdalaText" (
    "path" TEXT NOT NULL,
    "name" TEXT,
    "language" TEXT NOT NULL,
    "lawNumber" TEXT,
    "lawTypeId" INTEGER,
    "lawType" TEXT,
    "themeId" INTEGER,
    "theme" TEXT,
    "folderId" INTEGER,
    "folder" TEXT,
    "object" TEXT,
    "keywords" TEXT,
    "date" DATE,
    "uploadedAt" TIMESTAMP(3),
    "hash" TEXT NOT NULL,
    "seenAt" TIMESTAMP(3) NOT NULL,
    "change" JSONB,
    "changedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AdalaText_pkey" PRIMARY KEY ("path")
);

-- CreateTable
CREATE TABLE "AdalaRelease" (
    "id" INTEGER NOT NULL,
    "title" TEXT,
    "object" TEXT,
    "lawNumber" TEXT,
    "related" TEXT,
    "keywords" TEXT,
    "filePath" TEXT NOT NULL,
    "fileName" TEXT,
    "lawTypeId" INTEGER,
    "lawType" TEXT,
    "themeId" INTEGER,
    "theme" TEXT,
    "mainFolderParentId" INTEGER,
    "hijriDate" TEXT,
    "gregorianDate" DATE,
    "sggPublishingDate" TIMESTAMP(3),
    "publishingDate" TIMESTAMP(3),
    "hash" TEXT NOT NULL,
    "seenAt" TIMESTAMP(3) NOT NULL,
    "change" JSONB,
    "changedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AdalaRelease_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CrossCheck" (
    "language" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "path" TEXT NOT NULL,
    "uploadedAt" TIMESTAMP(3),
    "similarity" DOUBLE PRECISION,
    "outcome" TEXT NOT NULL,
    "checkedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CrossCheck_pkey" PRIMARY KEY ("language","number","position")
);

-- CreateIndex
CREATE INDEX "AdalaText_lawNumber_idx" ON "AdalaText"("lawNumber");

-- CreateIndex
CREATE INDEX "AdalaText_language_idx" ON "AdalaText"("language");

-- CreateIndex
CREATE INDEX "AdalaText_uploadedAt_idx" ON "AdalaText"("uploadedAt");

-- CreateIndex
CREATE INDEX "AdalaRelease_lawNumber_idx" ON "AdalaRelease"("lawNumber");

-- CreateIndex
CREATE INDEX "AdalaRelease_filePath_idx" ON "AdalaRelease"("filePath");

-- CreateIndex
CREATE INDEX "AdalaRelease_sggPublishingDate_idx" ON "AdalaRelease"("sggPublishingDate");

-- CreateIndex
CREATE INDEX "CrossCheck_path_idx" ON "CrossCheck"("path");

-- CreateIndex
CREATE INDEX "Entry_textNumber_idx" ON "Entry"("textNumber");

-- AddForeignKey
ALTER TABLE "CrossCheck" ADD CONSTRAINT "CrossCheck_language_number_position_fkey" FOREIGN KEY ("language", "number", "position") REFERENCES "Text"("language", "number", "position") ON DELETE CASCADE ON UPDATE CASCADE;
