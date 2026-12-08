-- CreateTable
CREATE TABLE "Decision" (
    "sourceId" INTEGER NOT NULL,
    "instance" INTEGER NOT NULL,
    "specialty" INTEGER NOT NULL,
    "number" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "dossiers" TEXT,
    "url" TEXT NOT NULL,
    "hash" TEXT NOT NULL,
    "seenAt" TIMESTAMP(3) NOT NULL,
    "change" JSONB,
    "changedAt" TIMESTAMP(3),
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Decision_pkey" PRIMARY KEY ("sourceId")
);

-- CreateTable
CREATE TABLE "DecisionAct" (
    "id" TEXT NOT NULL,
    "sourceId" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "mention" TEXT NOT NULL,
    "targetDoctype" TEXT NOT NULL,
    "targetNumber" TEXT NOT NULL,
    "resolvedLanguage" TEXT,
    "resolvedNumber" TEXT,
    "resolvedPosition" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DecisionAct_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Decision_instance_date_idx" ON "Decision"("instance", "date");

-- CreateIndex
CREATE INDEX "Decision_specialty_idx" ON "Decision"("specialty");

-- CreateIndex
CREATE INDEX "DecisionAct_targetDoctype_targetNumber_idx" ON "DecisionAct"("targetDoctype", "targetNumber");

-- CreateIndex
CREATE INDEX "DecisionAct_resolvedLanguage_resolvedNumber_resolvedPositio_idx" ON "DecisionAct"("resolvedLanguage", "resolvedNumber", "resolvedPosition");

-- CreateIndex
CREATE UNIQUE INDEX "DecisionAct_sourceId_number_key" ON "DecisionAct"("sourceId", "number");

-- AddForeignKey
ALTER TABLE "DecisionAct" ADD CONSTRAINT "DecisionAct_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "Decision"("sourceId") ON DELETE CASCADE ON UPDATE CASCADE;
