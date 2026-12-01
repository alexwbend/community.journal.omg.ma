-- CreateTable
CREATE TABLE "ModelCall" (
    "purpose" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "inputHash" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "request" JSONB NOT NULL,
    "response" JSONB NOT NULL,
    "inputTokens" INTEGER NOT NULL,
    "outputTokens" INTEGER NOT NULL,
    "costUsd" DECIMAL(16,10) NOT NULL,
    "batchId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ModelCall_pkey" PRIMARY KEY ("purpose","subject","model","inputHash")
);

-- CreateTable
CREATE TABLE "ModelBatch" (
    "id" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "providerBatchId" TEXT,
    "purpose" TEXT NOT NULL,
    "state" TEXT NOT NULL DEFAULT 'submitting',
    "items" INTEGER NOT NULL,
    "succeeded" INTEGER NOT NULL DEFAULT 0,
    "errored" INTEGER NOT NULL DEFAULT 0,
    "skipped" INTEGER NOT NULL DEFAULT 0,
    "costUsd" DECIMAL(16,10) NOT NULL DEFAULT 0,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endedAt" TIMESTAMP(3),

    CONSTRAINT "ModelBatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ModelBatchItem" (
    "batchId" TEXT NOT NULL,
    "customId" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "inputHash" TEXT NOT NULL,
    "request" JSONB NOT NULL,
    "state" TEXT NOT NULL DEFAULT 'submitted',
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ModelBatchItem_pkey" PRIMARY KEY ("batchId","customId")
);

-- CreateTable
CREATE TABLE "ModelPause" (
    "provider" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "since" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastProbeAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "probes" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "ModelPause_pkey" PRIMARY KEY ("provider")
);

-- CreateIndex
CREATE INDEX "ModelCall_batchId_idx" ON "ModelCall"("batchId");

-- CreateIndex
CREATE UNIQUE INDEX "ModelBatch_providerBatchId_key" ON "ModelBatch"("providerBatchId");

-- CreateIndex
CREATE INDEX "ModelBatch_state_idx" ON "ModelBatch"("state");

-- CreateIndex
CREATE INDEX "ModelBatchItem_purpose_subject_model_inputHash_idx" ON "ModelBatchItem"("purpose", "subject", "model", "inputHash");

-- AddForeignKey
ALTER TABLE "ModelCall" ADD CONSTRAINT "ModelCall_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "ModelBatch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ModelBatchItem" ADD CONSTRAINT "ModelBatchItem_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "ModelBatch"("id") ON DELETE CASCADE ON UPDATE CASCADE;
