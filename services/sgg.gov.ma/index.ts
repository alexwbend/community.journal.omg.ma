import database from '../database';
import { exists, save } from '../storage';

const API_URL = "https://www.sgg.gov.ma/arabe/DesktopModules/MVC/TableListBO/BO/AjaxMethod?_=1765741933062";

interface SourceIssue {
  BoId: number;
  BoNum: string;
  BoDate: string;  // Format: "/Date(timestamp)/"
  BoUrl: string;
}

function parseDate(dateString: string): Date {
  // Parse "/Date(1765148400000)/" or "/Date(-86400000)/" format
  const match = dateString.match(/\/Date\((-?\d+)\)\//);
  if (!match) {
    throw new Error(`Invalid date format: ${dateString}`);
  }
  return new Date(parseInt(match[1], 10));
}

export async function fetchIssues(): Promise<SourceIssue[]> {
  const response = await fetch(API_URL, {
    headers: {
      accept: "application/json, text/javascript, */*; q=0.01",
      "accept-language": "en,fr;q=0.9,en-US;q=0.8,la;q=0.7,ar;q=0.6",
      moduleid: "3111",
      requestverificationtoken: "XxpWHkypacNqrm9ZeGAHWhyNTJCSZaYr81VcQ0uuU8ThDDtI5d2QYVT0Jqq0MZfOSKh7Qw2",
      tabid: "847",
      "x-requested-with": "XMLHttpRequest",
    },
    referrer: "http://www.sgg.gov.ma/arabe/BulletinOfficiel.aspx",
    referrerPolicy: "strict-origin-when-cross-origin",
  });

  if (!response.ok) {
    throw new Error(`Failed to fetch issues: ${response.status}`);
  }

  return response.json();
}

export async function syncIssues(): Promise<{ created: number; updated: number; uploaded: number; total: number }> {
  const issues = await fetchIssues();
  
  let created = 0;
  let updated = 0;
  let uploaded = 0;

  for (const issue of issues) {
    console.log(`[sync] Processing issue ${issue.BoNum}`);

    const data = {
      id: issue.BoId,
      number: issue.BoNum,
      date: parseDate(issue.BoDate),
      url: issue.BoUrl,
    };

    const existing = await database.issue.findUnique({
      where: { id: issue.BoId }
    });

    if (existing) {
      console.log(`[sync] Updating issue ${issue.BoNum}`);
      await database.issue.update({
        where: { id: issue.BoId },
        data,
      });
      updated++;
    } else {
      console.log(`[sync] Creating issue ${issue.BoNum}`);
      await database.issue.create({ data });
      created++;
    }

    // Download PDF and upload to S3 if not already there
    const key = `${issue.BoNum}.pdf`;
    const alreadyInS3 = await exists(key);
    
    if (!alreadyInS3) {
      console.log(`[sync] Downloading and uploading PDF for issue ${issue.BoNum}`);
      try {
        const pdfResponse = await fetch(issue.BoUrl);
        if (pdfResponse.ok) {
          const buffer = await pdfResponse.arrayBuffer();
          await save(key, new Uint8Array(buffer));
          uploaded++;
          console.log(`[sync] Uploaded ${key} to S3`);
        }
      } catch (error) {
        console.error(`[sync] Failed to upload ${key}:`, (error as Error).message);
      }
    } else {
      console.log(`[sync] PDF for issue ${issue.BoNum} already exists in S3`);
    }
  }

  return { created, updated, uploaded, total: issues.length };
}

const SYNC_INTERVAL = 60 * 60 * 1000 * 24; // 1 hour in milliseconds

export default function ingestor() {
  // Schedule periodic sync
  setInterval(async () => {
    try {
      const result = await syncIssues();
      console.log(`[sync] Scheduled sync: ${result.created} created, ${result.updated} updated, ${result.uploaded} uploaded`);
    } catch (error) {
      console.error('[sync] Scheduled sync failed:', (error as Error).message);
    }
  }, SYNC_INTERVAL);

  console.log(`[sync] Scheduled to run every ${SYNC_INTERVAL / 1000 / 60} minutes`);
}

// Run sync if executed directly
if (import.meta.main) {
  syncIssues()
    .then(result => {
      console.log(`Sync complete: ${result.created} created, ${result.updated} updated, ${result.total} total`);
      process.exit(0);
    })
    .catch(error => {
      console.error('Sync failed:', error);
      process.exit(1);
    });
}
