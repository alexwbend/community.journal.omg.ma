-- CreateTable
CREATE TABLE "AknDocument" (
    "language" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "xml" TEXT NOT NULL,
    "valid" BOOLEAN NOT NULL,
    "schemaError" TEXT,
    "fidelity" DECIMAL(5,1) NOT NULL,
    "precision" DECIMAL(5,1) NOT NULL,
    "source" TEXT NOT NULL,
    "seededAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AknDocument_pkey" PRIMARY KEY ("language","number","position")
);

-- AddForeignKey
ALTER TABLE "AknDocument" ADD CONSTRAINT "AknDocument_language_number_position_fkey" FOREIGN KEY ("language", "number", "position") REFERENCES "Text"("language", "number", "position") ON DELETE CASCADE ON UPDATE CASCADE;

