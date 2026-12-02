-- CreateTable
CREATE TABLE "RuleDocument" (
    "language" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "xml" TEXT NOT NULL,
    "valid" BOOLEAN NOT NULL,
    "schemaError" TEXT,
    "grounded" BOOLEAN NOT NULL,
    "confined" BOOLEAN NOT NULL,
    "obligations" INTEGER NOT NULL,
    "permissions" INTEGER NOT NULL,
    "prohibitions" INTEGER NOT NULL,
    "rules" INTEGER NOT NULL,
    "source" TEXT NOT NULL,
    "seededAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RuleDocument_pkey" PRIMARY KEY ("language","number","position")
);

-- AddForeignKey
ALTER TABLE "RuleDocument" ADD CONSTRAINT "RuleDocument_language_number_position_fkey" FOREIGN KEY ("language", "number", "position") REFERENCES "AknDocument"("language", "number", "position") ON DELETE CASCADE ON UPDATE CASCADE;
