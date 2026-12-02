-- CreateTable
CREATE TABLE "Ref" (
    "id" TEXT NOT NULL,
    "language" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "href" TEXT NOT NULL,
    "eId" TEXT,
    "term" TEXT,
    "targetDoctype" TEXT,
    "targetNumber" TEXT,
    "targetDate" TEXT,
    "resolvedLanguage" TEXT,
    "resolvedNumber" TEXT,
    "resolvedPosition" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Ref_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Ref_language_number_position_idx" ON "Ref"("language", "number", "position");

-- CreateIndex
CREATE INDEX "Ref_targetDoctype_targetNumber_idx" ON "Ref"("targetDoctype", "targetNumber");

-- CreateIndex
CREATE INDEX "Ref_resolvedLanguage_resolvedNumber_resolvedPosition_idx" ON "Ref"("resolvedLanguage", "resolvedNumber", "resolvedPosition");

-- AddForeignKey
ALTER TABLE "Ref" ADD CONSTRAINT "Ref_language_number_position_fkey" FOREIGN KEY ("language", "number", "position") REFERENCES "AknDocument"("language", "number", "position") ON DELETE CASCADE ON UPDATE CASCADE;
