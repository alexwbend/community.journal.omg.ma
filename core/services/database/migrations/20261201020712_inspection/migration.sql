-- AlterTable
ALTER TABLE "Issue" ADD COLUMN     "hasIndex" BOOLEAN,
ADD COLUMN     "inspectedAt" TIMESTAMP(3),
ADD COLUMN     "inspectionAttempts" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "inspectionError" TEXT,
ADD COLUMN     "inspectionState" TEXT NOT NULL DEFAULT 'pending',
ADD COLUMN     "layer" TEXT,
ADD COLUMN     "pages" INTEGER;

-- CreateTable
CREATE TABLE "Page" (
    "language" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "index" INTEGER NOT NULL,
    "words" INTEGER NOT NULL,
    "image" BOOLEAN NOT NULL,
    "printed" INTEGER,
    "header" TEXT,

    CONSTRAINT "Page_pkey" PRIMARY KEY ("language","number","index")
);

-- CreateIndex
CREATE INDEX "Issue_inspectionState_idx" ON "Issue"("inspectionState");

-- AddForeignKey
ALTER TABLE "Page" ADD CONSTRAINT "Page_language_number_fkey" FOREIGN KEY ("language", "number") REFERENCES "Issue"("language", "number") ON DELETE CASCADE ON UPDATE CASCADE;

