import database from '../database';
import { exists, save } from '../storage';

const SITE = "https://www.sgg.gov.ma";

// The editions of the Bulletin officiel acquired, each listed by its own module on sgg.gov.ma (the table its page
// loads through AjaxMethod). The French page also lists the international conventions edition (module 3076),
// which is not acquired.
export const EDITIONS = {
  ar: { label: "النشرة العامة", path: "/arabe", moduleid: "3111", tabid: "847" },
  fr: { label: "Édition de traduction officielle", path: "", moduleid: "2873", tabid: "775" },
} as const;

export type Language = keyof typeof EDITIONS;

export function isLanguage(value: unknown): value is Language {
  return typeof value === "string" && value in EDITIONS;
}

interface SourceIssue {
  BoId: number;
  BoNum: string;   // e.g. "7559", "7554-bis"
  BoDate: string;  // Format: "/Date(timestamp)/"
  BoUrl: string;   // absolute, or relative to the site (e.g. "/BO/FR/2873/2026/BO_7552_Fr.pdf")
}

function parseDate(dateString: string): Date {
  // Parse "/Date(1765148400000)/" or "/Date(-86400000)/" format
  const match = dateString.match(/\/Date\((-?\d+)\)\//);
  if (!match) {
    throw new Error(`Invalid date format: ${dateString}`);
  }
  return new Date(parseInt(match[1], 10));
}

// sgg.gov.ma is slow and sometimes times out: retry a few times before giving up.
export async function fetchIssues(language: Language, attempts = 3): Promise<SourceIssue[]> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await requestIssues(language);
    } catch (error) {
      if (attempt >= attempts) throw error;
      console.warn(`[sync:${language}] Fetching issues failed (attempt ${attempt}/${attempts}): ${(error as Error).message}`);
      await new Promise((resolve) => setTimeout(resolve, attempt * 10_000));
    }
  }
}

async function requestIssues(language: Language): Promise<SourceIssue[]> {
  const edition = EDITIONS[language];
  const response = await fetch(`${SITE}${edition.path}/DesktopModules/MVC/TableListBO/BO/AjaxMethod?_=${Date.now()}`, {
    headers: {
      accept: "application/json, text/javascript, */*; q=0.01",
      "accept-language": "en,fr;q=0.9,en-US;q=0.8,la;q=0.7,ar;q=0.6",
      moduleid: edition.moduleid,
      requestverificationtoken: "XxpWHkypacNqrm9ZeGAHWhyNTJCSZaYr81VcQ0uuU8ThDDtI5d2QYVT0Jqq0MZfOSKh7Qw2",
      tabid: edition.tabid,
      "x-requested-with": "XMLHttpRequest",
    },
    referrer: `${SITE}${edition.path}/BulletinOfficiel.aspx`,
    referrerPolicy: "strict-origin-when-cross-origin",
  });

  if (!response.ok) {
    throw new Error(`Failed to fetch ${language} issues: ${response.status}`);
  }

  return response.json();
}

// R2 key of an issue's PDF: `ar/7559.pdf`, `fr/7554-bis.pdf`. This layout is the interface other projects
// (digits.solutions) read the gazette through.
export function key(language: Language, number: string): string {
  return `${language}/${number}.pdf`;
}

// Downloads an issue's PDF from sgg.gov.ma and stores it in R2. Skips issues already stored unless
// `force` is set. Returns whether it uploaded.
export async function archive(issue: { language: string; number: string; url: string }, force = false): Promise<boolean> {
  if (!isLanguage(issue.language)) throw new Error(`Unknown edition: ${issue.language}`);
  const target = key(issue.language, issue.number);
  if (!force && (await exists(target))) return false;
  const source = new URL(issue.url, SITE).toString();
  const body = await download(source);
  await save(target, body);
  return true;
}

class Missing extends Error {}

// sgg.gov.ma throttles bursts of downloads with 503s and dropped connections: retry those with a growing
// pause. A 404 means the file is not on the site, and is not retried.
async function download(source: string, attempts = 5): Promise<Uint8Array> {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(source, { signal: AbortSignal.timeout(5 * 60_000) });
      if (response.status === 404) throw new Missing(`Failed to download ${source}: 404`);
      if (!response.ok) throw new Error(`Failed to download ${source}: ${response.status}`);
      const body = new Uint8Array(await response.arrayBuffer());
      if (!isPdf(body)) throw new Missing(`${source} is not a PDF (${response.headers.get("content-type")}, ${body.length} bytes)`);
      return body;
    } catch (error) {
      if (error instanceof Missing || attempt >= attempts) throw error;
      await new Promise((resolve) => setTimeout(resolve, attempt * 30_000));
    }
  }
}

// sgg.gov.ma answers some missing files with an HTML page and a 200.
function isPdf(body: Uint8Array): boolean {
  return body.length > 4 && Buffer.from(body.subarray(0, 1024)).includes("%PDF");
}

// Runs `task` over `items`, `concurrency` at a time.
async function pool<T>(items: T[], concurrency: number, task: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const worker = async () => {
    while (next < items.length) await task(items[next++]!);
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, worker));
}

export interface SyncResult {
  language: Language;
  created: number;
  updated: number;
  uploaded: number;
  failed: { number: string; error: string }[];
  total: number;
}

// Syncs the newest `limit` issues of an edition (all of them when omitted), newest first, and archives each PDF
// not yet in R2: ~7.8k Arabic and ~4.9k French issues, tens of GB.
export async function syncIssues(language: Language, limit?: number, concurrency = 4): Promise<SyncResult> {
  // Some numbers carry stray whitespace on sgg.gov.ma ("5766 ").
  const issues = (await fetchIssues(language)).slice(0, limit).map((issue) => ({ ...issue, BoNum: issue.BoNum.trim() }));
  const result: SyncResult = { language, created: 0, updated: 0, uploaded: 0, failed: [], total: issues.length };

  for (const issue of issues) {
    const data = {
      language,
      id: issue.BoId,
      number: issue.BoNum,
      date: parseDate(issue.BoDate),
      url: issue.BoUrl,
    };
    const where = { language_id: { language, id: issue.BoId } };
    if (await database.issue.findUnique({ where })) {
      await database.issue.update({ where, data });
      result.updated++;
    } else {
      await database.issue.create({ data });
      result.created++;
    }
  }
  console.log(`[sync:${language}] ${result.created} created, ${result.updated} updated; archiving PDFs`);

  await pool(issues, concurrency, async (issue) => {
    try {
      if (await archive({ language, number: issue.BoNum, url: issue.BoUrl })) {
        result.uploaded++;
        console.log(`[sync:${language}] Uploaded ${key(language, issue.BoNum)}`);
      }
    } catch (error) {
      result.failed.push({ number: issue.BoNum, error: (error as Error).message });
      console.error(`[sync:${language}] Failed to archive ${key(language, issue.BoNum)}: ${(error as Error).message}`);
    }
  });

  return result;
}

function summary(result: SyncResult): string {
  return `[sync:${result.language}] ${result.created} created, ${result.updated} updated, ${result.uploaded} uploaded, ${result.failed.length} failed, ${result.total} total`;
}

const SYNC_INTERVAL = 24 * 60 * 60 * 1000; // 24 hours in milliseconds

async function run() {
  for (const language of Object.keys(EDITIONS) as Language[]) {
    try {
      console.log(summary(await syncIssues(language)));
    } catch (error) {
      console.error(`[sync:${language}] Sync failed:`, (error as Error).message);
    }
  }
}

// Syncs once now, then every SYNC_INTERVAL after the previous sync ends, so syncs never overlap.
export default function ingestor() {
  const loop = async () => {
    await run();
    setTimeout(loop, SYNC_INTERVAL);
    console.log(`[sync] Next sync in ${SYNC_INTERVAL / 1000 / 60 / 60} hours`);
  };
  void loop();
}

// Run sync if executed directly:
// `node --env-file=secrets/api.development.env --import tsx services/sgg.gov.ma/index.ts <ar|fr> [limit]`
if (import.meta.main) {
  const language = process.argv[2];
  if (!isLanguage(language)) {
    console.error(`Usage: index.ts <${Object.keys(EDITIONS).join("|")}> [limit]`);
    process.exit(1);
  }
  syncIssues(language, process.argv[3] ? Number(process.argv[3]) : undefined)
    .then(result => {
      console.log(summary(result));
      for (const failure of result.failed) console.log(`  ${failure.number}: ${failure.error}`);
      process.exit(0);
    })
    .catch(error => {
      console.error('Sync failed:', error);
      process.exit(1);
    });
}
