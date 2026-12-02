-- Each research project gets its page: its own write-up in markdown (`body`), which the site
-- renders under the project's title. Kept nullable and plain: the lists omit it, and a project
-- without one keeps its card.

-- AlterTable
ALTER TABLE "ResearchProject" ADD COLUMN "body" TEXT;
