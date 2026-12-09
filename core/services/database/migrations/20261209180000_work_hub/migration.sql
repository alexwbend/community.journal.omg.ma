-- CreateTable
CREATE TABLE "WorkResolution" (
    "kind" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "outcome" TEXT NOT NULL,
    "work" TEXT,
    "expression" TEXT,
    "evidence" TEXT,
    "candidates" TEXT[],
    "reason" TEXT,
    "hash" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WorkResolution_pkey" PRIMARY KEY ("kind","key")
);

-- CreateTable
CREATE TABLE "WorkRelation" (
    "subject" TEXT NOT NULL,
    "relation" TEXT NOT NULL,
    "target" TEXT NOT NULL,
    "outcome" TEXT NOT NULL,
    "object" TEXT,
    "candidates" TEXT[],
    "evidence" JSONB NOT NULL,
    "hash" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WorkRelation_pkey" PRIMARY KEY ("subject","relation","target")
);

-- CreateIndex
CREATE INDEX "WorkResolution_work_idx" ON "WorkResolution"("work");

-- CreateIndex
CREATE INDEX "WorkResolution_outcome_idx" ON "WorkResolution"("outcome");

-- CreateIndex
CREATE INDEX "WorkRelation_object_idx" ON "WorkRelation"("object");

-- CreateIndex
CREATE INDEX "WorkRelation_relation_outcome_idx" ON "WorkRelation"("relation", "outcome");
