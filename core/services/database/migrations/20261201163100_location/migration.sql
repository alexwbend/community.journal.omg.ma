-- AlterTable
ALTER TABLE "Issue" ADD COLUMN     "locatedAt" TIMESTAMP(3),
ADD COLUMN     "locationAttempts" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "locationError" TEXT,
ADD COLUMN     "locationState" TEXT NOT NULL DEFAULT 'pending';

-- AlterTable
ALTER TABLE "Text" ADD COLUMN     "startLine" INTEGER;

-- CreateIndex
CREATE INDEX "Issue_locationState_idx" ON "Issue"("locationState");

