-- The research page: what journal.omg.ma itself researches, as the backoffice maintains it — one
-- row per project (its title, what it is after, a link to more), ordered by `position`, shown
-- while `active`. Site content, not corpus: core's stages never write these rows; the api writes
-- them for the backoffice (resources/research.ts) and serves them to the public research page.

-- CreateTable
CREATE TABLE "ResearchProject" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "url" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "position" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ResearchProject_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ResearchProject_active_position_idx" ON "ResearchProject"("active", "position");
