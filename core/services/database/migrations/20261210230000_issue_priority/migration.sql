-- Steering: an operator's priority over the newest-first queue order. Every Issue-level
-- enricher orders by it first, descending; 0 is the ordinary corpus.
ALTER TABLE "Issue" ADD COLUMN "priority" INTEGER NOT NULL DEFAULT 0;

CREATE INDEX "Issue_priority_date_idx" ON "Issue" ("priority" DESC, "date" DESC);
