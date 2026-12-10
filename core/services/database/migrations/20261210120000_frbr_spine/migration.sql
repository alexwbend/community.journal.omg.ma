-- CreateTable
CREATE TABLE "AknWork" (
    "iri" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AknWork_pkey" PRIMARY KEY ("iri")
);

-- CreateTable
CREATE TABLE "AknExpression" (
    "iri" TEXT NOT NULL,
    "work" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AknExpression_pkey" PRIMARY KEY ("iri")
);

-- CreateTable
CREATE TABLE "AknManifestation" (
    "expression" TEXT NOT NULL,
    "format" TEXT NOT NULL,
    "key" TEXT,
    "hash" TEXT,
    "valid" BOOLEAN,
    "schemaError" TEXT,
    "fidelity" DECIMAL(5,1),
    "precision" DECIMAL(5,1),
    "source" TEXT,
    "seededAt" TIMESTAMP(3),
    "registryExpression" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AknManifestation_pkey" PRIMARY KEY ("expression","format")
);

-- CreateIndex
CREATE INDEX "AknExpression_work_idx" ON "AknExpression"("work");

-- CreateIndex
CREATE INDEX "AknManifestation_key_idx" ON "AknManifestation"("key");

-- CreateIndex
CREATE INDEX "AknManifestation_registryExpression_idx" ON "AknManifestation"("registryExpression");

-- AddForeignKey
ALTER TABLE "AknExpression" ADD CONSTRAINT "AknExpression_work_fkey" FOREIGN KEY ("work") REFERENCES "AknWork"("iri") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AknManifestation" ADD CONSTRAINT "AknManifestation_expression_fkey" FOREIGN KEY ("expression") REFERENCES "AknExpression"("iri") ON DELETE CASCADE ON UPDATE CASCADE;
