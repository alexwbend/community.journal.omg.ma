// The Flag model's writer: one call, `record`, is how a stage maintains its flags. It upserts
// what the stage detected and resolves what it did not — the two halves of running again —
// and nothing else: a dismissal is left as it is (a person judged the flag fine), and a
// resolution re-opens when the stage detects it again. So a flag outlives the string arrays
// Entry.flags and Text.checks could not.
//
// record(stage, subjects, detections) takes every subject it looked at (an entry, a text),
// with the codes it detected on it (none when it is fine), and returns two Prisma promises
// for the caller to await or to run inside its transaction: upsert the detections, resolve the
// rest of the stage's open flags on those subjects. Pass the database (or the transaction
// client) as the first argument. Detection must be a code from the rules (services/flags/
// rules.ts) with its detail as data; `splitCheck` turns the short strings the texts pipeline
// uses (`heading-on-page:2`, `offset-extrapolated`, `other:<note>`) into codes with detail.
import { Prisma } from "../database/client/client"
import type { PrismaClient, TransactionClient } from "../database/client/client"
import { rule } from "./rules"

// What a stage detected on one subject: the rule's code, and what was observed as data.
export interface Detection {
    code: string
    detail?: Prisma.InputJsonValue | null
}

// The subject of a flag: an entry of an issue's index, or the text it announces (later an issue).
export type Subject =
    | { subject: "entry"; language: string; number: string; position: number }
    | { subject: "text"; language: string; number: string; position: number }

// One of the texts pipeline's short strings, as a rule code with its detail (services/location:
// `heading-on-page:N`, `offset-<kind>`; digits.solutions' texts: `other:<note>`).
export function splitCheck(check: string): Detection {
    if (check.startsWith("heading-on-page:")) return { code: "heading-on-page", detail: { page: Number(check.slice(16)) } }
    if (check.startsWith("offset-")) return { code: "offset", detail: { offset: check.slice(7) } }
    if (check.startsWith("other:")) return { code: "other", detail: { note: check.slice(6) } }
    return { code: check, detail: null }
}

export function splitChecks(checks: readonly string[]): Detection[] {
    return checks.map(splitCheck)
}

// Bare codes, no detail: how an entry's verification codes become detections.
export function detections(codes: readonly string[]): Detection[] {
    return codes.map((code) => ({ code, detail: null }))
}

type Client = PrismaClient | TransactionClient

// The stage's write: upsert what it detected, resolve what it did not. Returns the two Prisma
// promises; the caller decides whether they run inside its transaction. Subjects it did not
// look at are left alone — a stage resolves only on the subjects of this run.
export function record(client: Client, stage: string, subjects: Subject[], detections: (readonly Detection[] | null)[] = []) {
    if (detections.length > 0 && subjects.length !== detections.length) {
        throw new Error(`flags: ${subjects.length} subjects, ${detections.length} detection lists`)
    }
    const found: { subject: Subject; code: string; detail: string }[] = []
    for (const [at, subject] of subjects.entries()) {
        for (const detection of detections[at] ?? []) {
            const byCode = rule(detection.code)
            if (!byCode) throw new Error(`flags: unknown code "${detection.code}"`)
            if (byCode.stage !== stage) throw new Error(`flags: "${detection.code}" is raised by stage ${byCode.stage}, not ${stage}`)
            if (byCode.subject !== subject.subject) throw new Error(`flags: "${detection.code}" belongs to a ${byCode.subject}, not an ${subject.subject}`)
            found.push({ subject, code: detection.code, detail: JSON.stringify(detection.detail ?? null) })
        }
    }

    const upsert = found.length
        ? client.$executeRawUnsafe(
              `INSERT INTO "Flag" (id, language, number, position, subject, code, stage, severity, detail, state,
                    "detectedAt", "raisedAt", "createdAt", "updatedAt")
              SELECT gen_random_uuid(), v.language, v.number, v.position::int, v.subject, v.code,
                    '${stage}', v.severity::text, nullif(v.detail, 'null')::jsonb, 'open', now(), now(), now(), now()
              FROM unnest($1::text[], $2::text[], $3::int[], $4::text[], $5::text[], $6::text[], $7::jsonb[])
                  AS v(language, number, position, subject, code, severity, detail)
              ON CONFLICT (language, number, position, subject, code) DO UPDATE SET
                  severity = EXCLUDED.severity,
                  detail = EXCLUDED.detail,
                  state = CASE WHEN "Flag".state IN ('open', 'dismissed') THEN "Flag".state ELSE 'open' END,
                  resolutions = CASE WHEN "Flag".state = 'resolved' THEN "Flag".resolutions + 1 ELSE "Flag".resolutions END,
                  "resolvedAt" = CASE WHEN "Flag".state = 'resolved' THEN NULL ELSE "Flag"."resolvedAt" END,
                  "detectedAt" = CASE
                      WHEN ("Flag".severity, "Flag".detail) IS DISTINCT FROM (EXCLUDED.severity, EXCLUDED.detail)
                          OR "Flag".state = 'resolved'
                      THEN EXCLUDED."detectedAt" ELSE "Flag"."detectedAt" END,
                  "updatedAt" = CASE
                      WHEN ("Flag".severity, "Flag".detail) IS DISTINCT FROM (EXCLUDED.severity, EXCLUDED.detail)
                          OR "Flag".state = 'resolved'
                      THEN now() ELSE "Flag"."updatedAt" END`,
              found.map((f) => f.subject.language),
              found.map((f) => f.subject.number),
              found.map((f) => f.subject.position),
              found.map((f) => f.subject.subject),
              found.map((f) => f.code),
              found.map((f) => rule(f.code)!.severity),
              found.map((f) => f.detail),
          )
        : Promise.resolve(0)

    const seen = found.map((f) => [f.subject.language, f.subject.number, f.subject.position, f.subject.subject, f.code] as const)
    const resolve = subjects.length
        ? client.$executeRawUnsafe(
              `UPDATE "Flag" f SET state = 'resolved', "resolvedAt" = now(), "updatedAt" = now()
              FROM unnest($1::text[], $2::text[], $3::int[], $4::text[]) AS v(language, number, position, subject)
              WHERE f.language = v.language AND f.number = v.number AND f.position = v.position AND f.subject = v.subject
                  AND f.stage = $5::text AND f.state = 'open'
                  AND NOT EXISTS (
                      SELECT 1 FROM unnest($6::text[], $7::text[], $8::int[], $9::text[], $10::text[])
                          AS d(language, number, position, subject, code)
                      WHERE d.language = f.language AND d.number = f.number AND d.position = f.position
                          AND d.subject = f.subject AND d.code = f.code
                  )`,
              subjects.map((s) => s.language),
              subjects.map((s) => s.number),
              subjects.map((s) => s.position),
              subjects.map((s) => s.subject),
              stage,
              seen.map((s) => s[0]),
              seen.map((s) => s[1]),
              seen.map((s) => s[2]),
              seen.map((s) => s[3]),
              seen.map((s) => s[4]),
          )
        : Promise.resolve(0)

    return [upsert, resolve] as [Prisma.PrismaPromise<number> | Promise<number>, Prisma.PrismaPromise<number> | Promise<number>]
}
