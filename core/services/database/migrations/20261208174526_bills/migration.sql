-- The bills of sgg.gov.ma's legislation pipeline (its Legislation page and the Conseil de
-- gouvernement agenda): not issues of the Bulletin officiel, so they get their own identity —
-- the document's place on the site (kind + path, its URL path; /LinkClick.aspx's query names
-- its file) — their own storage state (a text-layer channel: waiting while its PDF is not in
-- R2, ok once its pages are read, like the issues' inspection and reading combined) and their
-- own pages table. Nothing that reads or writes Issue changes. See the Bill model in
-- schema.prisma for what is acquired and what is deliberately not.

-- CreateTable
CREATE TABLE "Bill" (
    "kind" TEXT NOT NULL,
    "path" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "governmentCouncilAt" TIMESTAMP(3),
    "ministerialCouncilAt" TIMESTAMP(3),
    "hash" TEXT NOT NULL,
    "seenAt" TIMESTAMP(3) NOT NULL,
    "change" JSONB,
    "changedAt" TIMESTAMP(3),
    "readingState" TEXT NOT NULL DEFAULT 'pending',
    "readingAttempts" INTEGER NOT NULL DEFAULT 0,
    "readingError" TEXT,
    "pages" INTEGER,
    "layer" TEXT,
    "readAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Bill_pkey" PRIMARY KEY ("kind","path")
);

-- CreateTable
CREATE TABLE "BillPage" (
    "kind" TEXT NOT NULL,
    "path" TEXT NOT NULL,
    "index" INTEGER NOT NULL,
    "words" INTEGER NOT NULL,
    "image" BOOLEAN NOT NULL,
    "readable" BOOLEAN,
    "lines" JSONB,
    "linesSource" TEXT,
    "readAt" TIMESTAMP(3),

    CONSTRAINT "BillPage_pkey" PRIMARY KEY ("kind","path","index")
);

-- CreateIndex
CREATE INDEX "Bill_readingState_idx" ON "Bill"("readingState");

-- CreateIndex
CREATE INDEX "Bill_governmentCouncilAt_idx" ON "Bill"("governmentCouncilAt");

-- CreateIndex
CREATE INDEX "Bill_ministerialCouncilAt_idx" ON "Bill"("ministerialCouncilAt");

-- AddForeignKey
ALTER TABLE "BillPage" ADD CONSTRAINT "BillPage_kind_path_fkey" FOREIGN KEY ("kind", "path") REFERENCES "Bill"("kind", "path") ON DELETE CASCADE ON UPDATE CASCADE;
