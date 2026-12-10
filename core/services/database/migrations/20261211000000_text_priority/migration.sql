-- Steering, finer-grained: an operator's priority on a text, ahead of the akn and rules queues
-- (Issue's is ahead of the issue-level ones).
ALTER TABLE "Text" ADD COLUMN IF NOT EXISTS "priority" INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS "Text_priority_idx" ON "Text"("priority");
