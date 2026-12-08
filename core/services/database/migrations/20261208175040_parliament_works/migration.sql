-- CreateTable
CREATE TABLE "Work" (
    "source" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "state" TEXT,
    "session" TEXT,
    "approvedAt" DATE,
    "hash" TEXT NOT NULL,
    "seenAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Work_pkey" PRIMARY KEY ("source","number")
);

-- CreateTable
CREATE TABLE "Version" (
    "source" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "kind" TEXT,
    "reading" INTEGER,
    "label" TEXT,
    "date" DATE,
    "url" TEXT NOT NULL,
    "hash" TEXT NOT NULL,
    "seenAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Version_pkey" PRIMARY KEY ("source","number","position")
);

-- CreateIndex
CREATE INDEX "Work_source_state_idx" ON "Work"("source", "state");

-- CreateIndex
CREATE INDEX "Work_source_seenAt_idx" ON "Work"("source", "seenAt");

-- CreateIndex
CREATE INDEX "Work_kind_idx" ON "Work"("kind");

-- CreateIndex
CREATE INDEX "Version_source_number_idx" ON "Version"("source", "number");

-- CreateIndex
CREATE INDEX "Version_source_seenAt_idx" ON "Version"("source", "seenAt");

-- CreateIndex
CREATE INDEX "Version_kind_idx" ON "Version"("kind");

-- AddForeignKey
ALTER TABLE "Version" ADD CONSTRAINT "Version_source_number_fkey" FOREIGN KEY ("source", "number") REFERENCES "Work"("source", "number") ON DELETE CASCADE ON UPDATE CASCADE;
