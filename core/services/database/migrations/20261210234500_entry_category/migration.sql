-- The categorization cache (enrichers/categorize.ts): SubQ Snap's answers per distinct entry
-- text, and the entry's link to its row.
CREATE TABLE "EntryCategory" (
    "key" TEXT NOT NULL,
    "title" TEXT,
    "answers" JSONB NOT NULL,
    "model" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EntryCategory_pkey" PRIMARY KEY ("key")
);

ALTER TABLE "Entry" ADD COLUMN IF NOT EXISTS "categoryKey" TEXT;

CREATE INDEX IF NOT EXISTS "Entry_categoryKey_idx" ON "Entry"("categoryKey");

ALTER TABLE "Entry" ADD CONSTRAINT "Entry_categoryKey_fkey"
    FOREIGN KEY ("categoryKey") REFERENCES "EntryCategory"("key") ON DELETE SET NULL ON UPDATE CASCADE;
