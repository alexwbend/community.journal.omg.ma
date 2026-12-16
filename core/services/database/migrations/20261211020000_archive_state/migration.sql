-- The archive pass keeps its own state per issue (sources/sgg.gov.ma/archive.ts): a PDF known
-- stored is not checked against R2 again every day, and a missing or failed one retries on its
-- own schedule. Inspection sets it back to pending when it finds no PDF.
ALTER TABLE "Issue" ADD COLUMN "archiveState" TEXT NOT NULL DEFAULT 'pending';
ALTER TABLE "Issue" ADD COLUMN "archiveAttempts" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Issue" ADD COLUMN "archiveError" TEXT;
ALTER TABLE "Issue" ADD COLUMN "archivedAt" TIMESTAMP(3);

CREATE INDEX "Issue_archiveState_idx" ON "Issue"("archiveState");
