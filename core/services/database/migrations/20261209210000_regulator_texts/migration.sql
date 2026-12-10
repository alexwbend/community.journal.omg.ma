-- AlterTable
ALTER TABLE "RegulatorDocument" ADD COLUMN     "kind" TEXT,
ADD COLUMN     "text" TEXT,
ADD COLUMN     "textAt" TIMESTAMP(3),
ADD COLUMN     "textChars" INTEGER;

-- CreateIndex
CREATE INDEX "RegulatorDocument_kind_idx" ON "RegulatorDocument"("kind");

