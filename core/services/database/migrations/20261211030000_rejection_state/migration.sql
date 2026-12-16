-- Terminal rejection for the akn and rules conversions (enrichers/akn.ts, rules.ts): a row the
-- gate rejected leaves its queue until it is recycled a month later, and the report counts it as
-- failed rather than as forever remaining.
ALTER TABLE "Text" ADD COLUMN "aknRejectedAt" TIMESTAMP(3);
ALTER TABLE "Text" ADD COLUMN "rulesRejectedAt" TIMESTAMP(3);
