-- AlterTable
ALTER TABLE "Issue" ADD COLUMN     "readAt" TIMESTAMP(3),
ADD COLUMN     "readingAttempts" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "readingError" TEXT,
ADD COLUMN     "readingState" TEXT NOT NULL DEFAULT 'pending';

-- AlterTable
ALTER TABLE "Page" ADD COLUMN     "lines" JSONB,
ADD COLUMN     "linesSource" TEXT,
ADD COLUMN     "readAt" TIMESTAMP(3),
ADD COLUMN     "readable" BOOLEAN;

-- CreateIndex
CREATE INDEX "Issue_readingState_idx" ON "Issue"("readingState");
