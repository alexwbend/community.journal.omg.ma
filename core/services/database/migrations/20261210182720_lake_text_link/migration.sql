-- DropForeignKey
ALTER TABLE "Ref" DROP CONSTRAINT "Ref_language_number_position_fkey";

-- DropForeignKey
ALTER TABLE "RuleDocument" DROP CONSTRAINT "RuleDocument_language_number_position_fkey";

-- AlterTable
ALTER TABLE "Text" ADD COLUMN     "manifestationExpression" TEXT,
ADD COLUMN     "manifestationFormat" TEXT;

-- CreateIndex
CREATE INDEX "Text_manifestationExpression_idx" ON "Text"("manifestationExpression");

-- AddForeignKey
ALTER TABLE "Text" ADD CONSTRAINT "Text_manifestationExpression_manifestationFormat_fkey" FOREIGN KEY ("manifestationExpression", "manifestationFormat") REFERENCES "AknManifestation"("expression", "format") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Ref" ADD CONSTRAINT "Ref_language_number_position_fkey" FOREIGN KEY ("language", "number", "position") REFERENCES "Text"("language", "number", "position") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RuleDocument" ADD CONSTRAINT "RuleDocument_language_number_position_fkey" FOREIGN KEY ("language", "number", "position") REFERENCES "Text"("language", "number", "position") ON DELETE CASCADE ON UPDATE CASCADE;
