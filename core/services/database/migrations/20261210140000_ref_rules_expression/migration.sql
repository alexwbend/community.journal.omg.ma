-- AlterTable
ALTER TABLE "Ref" ADD COLUMN "expression" TEXT;

-- AlterTable
ALTER TABLE "RuleDocument" ADD COLUMN "expression" TEXT;

-- CreateIndex
CREATE INDEX "Ref_expression_idx" ON "Ref"("expression");

-- CreateIndex
CREATE INDEX "RuleDocument_expression_idx" ON "RuleDocument"("expression");

-- AddForeignKey
ALTER TABLE "Ref" ADD CONSTRAINT "Ref_expression_fkey" FOREIGN KEY ("expression") REFERENCES "AknExpression"("iri") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RuleDocument" ADD CONSTRAINT "RuleDocument_expression_fkey" FOREIGN KEY ("expression") REFERENCES "AknExpression"("iri") ON DELETE CASCADE ON UPDATE CASCADE;
