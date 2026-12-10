-- CreateTable
CREATE TABLE "Organization" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Organization_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Membership" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'member',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Membership_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Watchlist" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "portal" TEXT,
    "sections" TEXT[],
    "keywords" TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Watchlist_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RegulatorTriage" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "portal" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "state" TEXT NOT NULL DEFAULT 'new',
    "assignee" TEXT,
    "watchlist" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RegulatorTriage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RegulatorNote" (
    "id" TEXT NOT NULL,
    "triageId" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RegulatorNote_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Organization_slug_key" ON "Organization"("slug");

-- CreateIndex
CREATE INDEX "Membership_subject_idx" ON "Membership"("subject");

-- CreateIndex
CREATE UNIQUE INDEX "Membership_organizationId_subject_key" ON "Membership"("organizationId", "subject");

-- CreateIndex
CREATE UNIQUE INDEX "Watchlist_organizationId_name_key" ON "Watchlist"("organizationId", "name");

-- CreateIndex
CREATE INDEX "RegulatorTriage_organizationId_state_idx" ON "RegulatorTriage"("organizationId", "state");

-- CreateIndex
CREATE INDEX "RegulatorTriage_assignee_idx" ON "RegulatorTriage"("assignee");

-- CreateIndex
CREATE UNIQUE INDEX "RegulatorTriage_organizationId_portal_documentId_key" ON "RegulatorTriage"("organizationId", "portal", "documentId");

-- CreateIndex
CREATE INDEX "RegulatorNote_triageId_createdAt_idx" ON "RegulatorNote"("triageId", "createdAt");

-- AddForeignKey
ALTER TABLE "Membership" ADD CONSTRAINT "Membership_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Watchlist" ADD CONSTRAINT "Watchlist_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RegulatorTriage" ADD CONSTRAINT "RegulatorTriage_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RegulatorTriage" ADD CONSTRAINT "RegulatorTriage_portal_documentId_fkey" FOREIGN KEY ("portal", "documentId") REFERENCES "RegulatorDocument"("portal", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RegulatorNote" ADD CONSTRAINT "RegulatorNote_triageId_fkey" FOREIGN KEY ("triageId") REFERENCES "RegulatorTriage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

