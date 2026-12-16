-- The cross-process budget for model calls (services/models/lease.ts): slots for the concurrency
-- cap, and one claim per request being paid for, so two stages never pay for the same answer.
-- A lease carries an expiry the holder renews; a crashed holder's lease frees itself.
CREATE TABLE "ModelLease" (
    "name" TEXT NOT NULL,
    "holder" TEXT,
    "expiresAt" TIMESTAMP(3),
    CONSTRAINT "ModelLease_pkey" PRIMARY KEY ("name")
);
