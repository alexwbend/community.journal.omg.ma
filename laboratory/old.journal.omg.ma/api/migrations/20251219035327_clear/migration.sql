-- CreateTable
CREATE TABLE "IssueAnalysis" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "issue" INTEGER NOT NULL,
    "symbol" INTEGER NOT NULL,
    "chars" INTEGER NOT NULL,
    "percentage" REAL NOT NULL,
    CONSTRAINT "IssueAnalysis_issue_fkey" FOREIGN KEY ("issue") REFERENCES "Issue" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "IssueAnalysis_symbol_fkey" FOREIGN KEY ("symbol") REFERENCES "Symbol" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "IssueAnalysis_issue_symbol_key" ON "IssueAnalysis"("issue", "symbol");
