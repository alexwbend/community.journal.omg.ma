import express from "express";
import database from "../services/database";
import { Prisma } from "../services/database/client/client";
import { presentation } from "../services/identity/verify";
import { CONFINEMENT, citedNumbers, confinedTo, noted, numbered, refusal, resolveSources, retrieve } from "../services/chat/retrieval";
import { SOURCES_MAX, readHints, readSources, scopeMode, scoped, sourceKey, storedHints } from "../services/chat/scope";
import type { Hints, Source } from "../services/chat/scope";
import { Spoken, compose as modelCall } from "../services/chat/model";
import { atomText, evaluate, evaluateScaspAsync, evaluationText, evaluationView, normalize, readScenario, relationVocabulary, relationWords, scaspAvailable } from "../core/services/evaluate";
import type { Evaluation, ScenarioRequest } from "../core/services/evaluate";
import { blocksText, lastCase, readBlocks } from "../services/chat/blocks";
import type { Block } from "../services/chat/blocks";
import { actSteer, factsSteer } from "../services/chat/steer";
import { readCase } from "../services/chat/rules";
import type { Companion } from "../services/chat/rules";
import { suggest } from "../services/chat/suggest";
import { ApiError, DEFAULT_SIZE, MAX_SIZE, badParameter, group, handler, integer, paging, send, sorting } from "./jsonapi";
import { capture } from "../services/analytics/server";

// The chat window's history — a professional's conversations and their messages — as JSON:API 1.1
// (https://jsonapi.org/format/), described by /openapi.yaml. The identity's half has landed: the
// caller proves itself with the signed-in user's access token (Authorization: Bearer …, verified
// by services/identity/verify.ts), and the professional role decides the door — the claim a
// FlagDecision trusts, and the mock era trusted, is no more. The account is the token's `sub`;
// the routes act on it alone, and anything else answers 404, quietly: whoever asks without proof
// cannot tell which conversations exist. The engine (chat: confined and cited answers) takes these
// routes over when it lands — same history, same shape.
//
// The workbench's half: a dossier (/chat/dossiers) is one matter of the professional's and the
// unit of isolation - several conversations, the sources pinned to it, the standing hints its
// questions are asked under. A question may carry references and hints of its own
// (services/chat/scope.ts); in a dossier's conversation it inherits the dossier's when it names
// none. Nothing of one dossier is read while answering in another.
const router = express.Router();

const SORTS = ["updated"] as const;

// What a question and a title may weigh: a question is a case in words, not a document.
const QUESTION_CHARS = 8000;
const TITLE_CHARS = 120;

const ID = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;

// The role that opens the chat surface, in the realms the project signs in through.
const PROFESSIONAL = process.env.PROFESSIONAL_ROLE ?? "professional";

// The proven account behind the request: a verified token, the professional's role on it, and
// the subject history is kept under. Nothing else about the request says who is asking.
async function claimed(request: express.Request): Promise<string> {
    const presented = await presentation(request);
    if ("refusal" in presented) {
        throw new ApiError(401, "Unauthenticated", `The chat surface needs a signed-in professional of the identity's realm; ${presented.refusal}.`);
    }
    if (!presented.account.roles.includes(PROFESSIONAL)) {
        throw new ApiError(403, "Forbidden", `The chat surface needs the professional's membership: the account does not carry the "${PROFESSIONAL}" role.`);
    }
    return presented.account.subject;
}

async function find(id: string, subject: string) {
    const row = ID.test(id) ? await database.chatConversation.findUnique({ where: { id } }) : null;
    // A mismatch is not the caller's conversation; it does not exist as far as they can tell.
    return row && row.subject === subject ? row : null;
}

type Conversation = NonNullable<Awaited<ReturnType<typeof find>>>;

function path(conversation: Pick<Conversation, "id">) {
    return `/chat/conversations/${conversation.id}`;
}

// A conversation as the list shows it: what it was called and when it was last spoken in.
function resource(conversation: Conversation) {
    return {
        type: "chat-conversations",
        id: conversation.id,
        attributes: { title: conversation.title, dossier: conversation.dossierId, createdAt: conversation.createdAt, updatedAt: conversation.updatedAt },
        links: { self: path(conversation) },
    };
}

// A JSON:API document's attributes, for a resource of that type - or the 400 that says its shape.
function attributesOf(body: unknown, type: string): Record<string, unknown> {
    const documented = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
    const data = documented(body) ? body.data : undefined;
    if (!documented(data)) throw new ApiError(400, "Invalid document", "The body must carry a JSON:API document: { data: { type, attributes } }.");
    if (data.type !== type) throw new ApiError(400, "Invalid document", `The document's type is "${type}".`);
    if (!documented(data.attributes)) throw new ApiError(400, "Invalid document", "The document carries its attributes: { data: { type, attributes } }.");
    return data.attributes;
}

// A dossier of the account's, its pinned sources with it - or nothing, quietly, like a
// conversation that is not the caller's.
async function findDossier(id: string, subject: string) {
    const row = ID.test(id)
        ? await database.chatDossier.findUnique({ where: { id }, include: { Sources: { orderBy: { createdAt: "asc" } }, _count: { select: { Conversations: true } } } })
        : null;
    return row && row.subject === subject ? row : null;
}

type Dossier = NonNullable<Awaited<ReturnType<typeof findDossier>>>;

const noDossier = (id: string) => new ApiError(404, "Not found", `No dossier "${id}"; dossiers are listed with their ids at /chat/dossiers.`);

// A pinned source as a question takes it.
function pinned(source: Dossier["Sources"][number]): Source {
    return {
        language: source.language,
        issue: source.number,
        position: source.position,
        ...(source.eId ? { eId: source.eId } : {}),
        ...(source.label ? { label: source.label } : {}),
        title: source.title,
        date: source.date,
    };
}

// A dossier as the workbench shows it: its name, its standing hints, the sources pinned to it
// and how many conversations it holds.
function dossierResource(dossier: Dossier) {
    return {
        type: "chat-dossiers",
        id: dossier.id,
        attributes: {
            title: dossier.title,
            hints: storedHints(dossier.hints),
            sources: dossier.Sources.map((source) => ({ id: source.id, ...pinned(source) })),
            conversations: dossier._count.Conversations,
            createdAt: dossier.createdAt,
            updatedAt: dossier.updatedAt,
        },
        links: { self: `/chat/dossiers/${dossier.id}` },
    };
}

// A dossier's title and hints out of a document's attributes; `needsTitle` for a new one.
function dossierChanges(attributes: Record<string, unknown>, needsTitle: boolean): { title?: string; hints?: Hints } {
    const changes: { title?: string; hints?: Hints } = {};
    if (attributes.title !== undefined || needsTitle) {
        if (typeof attributes.title !== "string" || !attributes.title.trim()) throw new ApiError(400, "Invalid document", "A dossier needs a title: the matter's name.");
        changes.title = attributes.title.trim().slice(0, TITLE_CHARS);
    }
    if (attributes.hints !== undefined) {
        const read = readHints(attributes.hints);
        if ("reason" in read) throw new ApiError(400, "Invalid document", read.reason);
        changes.hints = read.hints;
    }
    return changes;
}

// GET /chat/dossiers: the account's dossiers, recently worked in first.
router.get(
    "/dossiers",
    handler(async (request, response) => {
        const unknown = Object.keys(request.query).find((name) => !["page"].includes(name));
        if (unknown) throw badParameter(unknown, `Unknown query parameter "${unknown}"; expected page[...].`);
        const account = await claimed(request);
        const page = group(request.query, "page", ["number", "size"]);
        const number = integer("page[number]", page.number, 1);
        const size = integer("page[size]", page.size, DEFAULT_SIZE, MAX_SIZE);
        const where: Prisma.ChatDossierWhereInput = { subject: account };
        const [rows, total] = await Promise.all([
            database.chatDossier.findMany({
                where,
                orderBy: { updatedAt: "desc" },
                skip: (number - 1) * size,
                take: size,
                include: { Sources: { orderBy: { createdAt: "asc" } }, _count: { select: { Conversations: true } } },
            }),
            database.chatDossier.count({ where }),
        ]);
        send(response, { ...paging("/chat/dossiers", request.query, number, size, total), data: rows.map(dossierResource) });
    }),
);

// POST /chat/dossiers: a matter is opened; its name is the professional's.
router.post(
    "/dossiers",
    handler(async (request, response) => {
        const account = await claimed(request);
        const changes = dossierChanges(attributesOf(request.body, "chat-dossiers"), true);
        const created = await database.chatDossier.create({
            data: { subject: account, title: changes.title!, ...(changes.hints ? { hints: changes.hints as Prisma.InputJsonValue } : {}) },
        });
        const row = (await findDossier(created.id, account))!;
        response.set("Location", `/chat/dossiers/${row.id}`);
        send(response, { data: dossierResource(row), links: { self: `/chat/dossiers/${row.id}` } }, 201);
    }),
);

// GET /chat/dossiers/:id: one dossier, with its sources and hints.
router.get(
    "/dossiers/:id",
    handler(async (request, response) => {
        const account = await claimed(request);
        const id = (request.params as Record<string, string>).id!;
        const row = await findDossier(id, account);
        if (!row) throw noDossier(id);
        send(response, { data: dossierResource(row), links: { self: `/chat/dossiers/${row.id}` } });
    }),
);

// PATCH /chat/dossiers/:id: the dossier renamed, or its standing hints replaced - the hints
// given are the hints kept, whole.
router.patch(
    "/dossiers/:id",
    handler(async (request, response) => {
        const account = await claimed(request);
        const id = (request.params as Record<string, string>).id!;
        const row = await findDossier(id, account);
        if (!row) throw noDossier(id);
        const changes = dossierChanges(attributesOf(request.body, "chat-dossiers"), false);
        await database.chatDossier.update({
            where: { id: row.id },
            data: { ...(changes.title ? { title: changes.title } : {}), ...(changes.hints ? { hints: changes.hints as Prisma.InputJsonValue } : {}), updatedAt: new Date() },
        });
        send(response, { data: dossierResource((await findDossier(id, account))!), links: { self: `/chat/dossiers/${row.id}` } });
    }),
);

// DELETE /chat/dossiers/:id: the matter closed - its conversations, their messages and its
// pinned sources go with it.
router.delete(
    "/dossiers/:id",
    handler(async (request, response) => {
        const account = await claimed(request);
        const id = (request.params as Record<string, string>).id!;
        const row = await findDossier(id, account);
        if (!row) throw noDossier(id);
        await database.chatDossier.delete({ where: { id: row.id } });
        response.status(204).end();
    }),
);

// The references a document names, as the corpus knows them - or the 400 that names the ones it
// does not. What a source is called is the corpus's to say, never the client's.
async function sourcesOf(value: unknown): Promise<Source[]> {
    const read = readSources(value);
    if ("reason" in read) throw new ApiError(400, "Invalid document", read.reason);
    const { found, missing } = await resolveSources(read.sources);
    if (missing.length) {
        throw new ApiError(400, "Invalid document", `Not in the corpus: ${missing.map(sourceKey).join(", ")} - a reference names a text the explorer lists, and an element its act has.`);
    }
    return found;
}

// POST /chat/dossiers/:id/sources: a text of the corpus - or one article of its act - pinned
// to the dossier. Pinning what is already pinned answers with the pin there is.
router.post(
    "/dossiers/:id/sources",
    handler(async (request, response) => {
        const account = await claimed(request);
        const id = (request.params as Record<string, string>).id!;
        const row = await findDossier(id, account);
        if (!row) throw noDossier(id);
        const [source] = await sourcesOf([attributesOf(request.body, "chat-dossier-sources")]);
        const already = row.Sources.some((entry) => sourceKey(pinned(entry)) === sourceKey(source!));
        if (!already) {
            if (row.Sources.length >= SOURCES_MAX) throw new ApiError(409, "Conflict", `A dossier pins at most ${SOURCES_MAX} sources; unpin one first.`);
            await database.chatDossierSource.create({
                data: {
                    dossierId: row.id,
                    language: source!.language,
                    number: source!.issue,
                    position: source!.position,
                    eId: source!.eId ?? null,
                    label: source!.label ?? null,
                    title: source!.title ?? null,
                    date: source!.date ?? null,
                },
            });
            await database.chatDossier.update({ where: { id: row.id }, data: { updatedAt: new Date() } });
        }
        send(response, { data: dossierResource((await findDossier(id, account))!), links: { self: `/chat/dossiers/${row.id}` } }, already ? 200 : 201);
    }),
);

// DELETE /chat/dossiers/:id/sources/:source: a source unpinned; the answers that cited it keep
// their citations.
router.delete(
    "/dossiers/:id/sources/:source",
    handler(async (request, response) => {
        const account = await claimed(request);
        const { id, source } = request.params as Record<string, string>;
        const row = await findDossier(id!, account);
        if (!row) throw noDossier(id!);
        const pin = row.Sources.find((entry) => entry.id === source);
        if (!pin) throw new ApiError(404, "Not found", `No source "${source}" pinned to dossier "${id}".`);
        await database.chatDossierSource.delete({ where: { id: pin.id } });
        send(response, { data: dossierResource((await findDossier(id!, account))!), links: { self: `/chat/dossiers/${row.id}` } });
    }),
);

// GET /chat/conversations: the account's conversations, recently spoken in first.
router.get(
    "/conversations",
    handler(async (request, response) => {
        const unknown = Object.keys(request.query).find((name) => !["filter", "page", "sort"].includes(name));
        if (unknown) throw badParameter(unknown, `Unknown query parameter "${unknown}"; expected filter[dossier], page[...] or sort.`);

        const account = await claimed(request);
        // filter[dossier]: a dossier's id for its conversations, "none" for the unfiled ones.
        const filter = group(request.query, "filter", ["dossier"]);
        if (filter.dossier !== undefined && filter.dossier !== "none" && !ID.test(filter.dossier)) {
            throw badParameter("filter[dossier]", 'filter[dossier] is a dossier\'s id, or "none" for the conversations outside any.');
        }
        const page = group(request.query, "page", ["number", "size"]);
        const number = integer("page[number]", page.number, 1);
        const size = integer("page[size]", page.size, DEFAULT_SIZE, MAX_SIZE);
        const orderBy = sorting(request.query, SORTS, "-updated").map(
            ([field, direction]) => ({ [field === "updated" ? "updatedAt" : "createdAt"]: direction }) as Prisma.ChatConversationOrderByWithRelationInput,
        );

        const where: Prisma.ChatConversationWhereInput = {
            subject: account,
            ...(filter.dossier === undefined ? {} : { dossierId: filter.dossier === "none" ? null : filter.dossier }),
        };
        const [rows, total] = await Promise.all([
            database.chatConversation.findMany({ where, orderBy, skip: (number - 1) * size, take: size }),
            database.chatConversation.count({ where }),
        ]);

        send(response, {
            ...paging("/chat/conversations", request.query, number, size, total),
            data: rows.map(resource),
        });
    }),
);

// The dossier a conversation document names: its id, or null for none - and it must be the
// account's own, or it does not exist.
async function dossierOf(value: unknown, subject: string): Promise<string | null> {
    if (value === null) return null;
    if (typeof value !== "string") throw new ApiError(400, "Invalid document", "A conversation's dossier is a dossier's id, or null for none.");
    const row = await findDossier(value, subject);
    if (!row) throw new ApiError(400, "Invalid document", `No dossier "${value}"; dossiers are listed with their ids at /chat/dossiers.`);
    return row.id;
}

// POST /chat/conversations: the window opens a conversation; its title is the first question's
// first words, as the client sends it - and its dossier, when it is opened in one.
router.post(
    "/conversations",
    handler(async (request, response) => {
        const account = await claimed(request);
        const attributes = attributesOf(request.body, "chat-conversations");
        if (typeof attributes.title !== "string" || !attributes.title.trim()) {
            throw new ApiError(400, "Invalid document", "A conversation needs a title: its first question's first words.");
        }
        const dossierId = attributes.dossier === undefined ? null : await dossierOf(attributes.dossier, account);

        const row = await database.chatConversation.create({ data: { subject: account, title: attributes.title.trim().slice(0, TITLE_CHARS), dossierId } });
        if (dossierId) await database.chatDossier.update({ where: { id: dossierId }, data: { updatedAt: new Date() } });
        response.set("Location", path(row));
        send(response, { data: resource(row), links: { self: path(row) } }, 201);
    }),
);

// PATCH /chat/conversations/:id: a conversation renamed, or filed - moved into a dossier, or
// out of any. Its messages stay as they were answered: an answer keeps the scope it was given.
router.patch(
    "/conversations/:id",
    handler(async (request, response) => {
        const account = await claimed(request);
        const id = (request.params as Record<string, string>).id!;
        const row = await find(id, account);
        if (!row) throw new ApiError(404, "Not found", `No conversation "${id}"; conversations are listed with their ids at /chat/conversations.`);
        const attributes = attributesOf(request.body, "chat-conversations");
        const data: { title?: string; dossierId?: string | null } = {};
        if (attributes.title !== undefined) {
            if (typeof attributes.title !== "string" || !attributes.title.trim()) throw new ApiError(400, "Invalid document", "A conversation's title is text.");
            data.title = attributes.title.trim().slice(0, TITLE_CHARS);
        }
        if (attributes.dossier !== undefined) data.dossierId = await dossierOf(attributes.dossier, account);
        const changed = await database.chatConversation.update({ where: { id: row.id }, data });
        send(response, { data: resource(changed), links: { self: path(changed) } });
    }),
);

// The messages of a conversation, oldest first, citations with them.
async function messages(conversationId: string) {
    return database.chatMessage.findMany({ where: { conversationId }, orderBy: { createdAt: "asc" } });
}

// GET /chat/conversations/:id: one conversation with its messages, the history the window
// recreates its thread from.
router.get(
    "/conversations/:id",
    handler(async (request, response) => {
        const account = await claimed(request);
        const id = (request.params as Record<string, string>).id!;
        const row = await find(id, account);
        if (!row) throw new ApiError(404, "Not found", `No conversation "${id}"; conversations are listed with their ids at /chat/conversations.`);
        const spoken = await messages(row.id);
        send(response, {
            data: {
                ...resource(row),
                attributes: {
                    title: row.title,
                    dossier: row.dossierId,
                    createdAt: row.createdAt,
                    updatedAt: row.updatedAt,
                    messages: spoken.map((message) => ({
                        id: message.id,
                        role: message.role,
                        text: message.text,
                        blocks: readBlocks(message.blocks),
                        citations: message.citations ?? [],
                        createdAt: message.createdAt,
                    })),
                },
            },
            links: { self: path(row) },
        });
    }),
);

// The card an answer cites: the act it stood on, as the window renders it.
interface Citation {
    language: string;
    issue: string;
    position: number;
    title: string | null;
    date: string | null;
}

// The case as it was read, for the professional to check: its facts and what it left open, as
// lines in the act's terms, and the request itself for the next turn to amend.
function caseBlock(request: ScenarioRequest): Block {
    return {
        kind: "case",
        act: request.act,
        facts: request.facts.map(atomText),
        open: [...new Set((request.open ?? []).map(relationWords))],
        ...(request.asOf ? { asOf: request.asOf } : {}),
        request,
    };
}

// The engine that decides: s(CASP) when the machine has it - run without holding the process, so
// other threads keep streaming - and the oracle, the reference, when it is absent or when its
// run fails. The answer names the engine that spoke, so a fallback is never a disguise.
async function decide(base: ReturnType<typeof normalize>, scenario: { facts: ScenarioRequest["facts"]; asOf?: string; open?: string[] }): Promise<Evaluation> {
    if (scaspAvailable()) {
        try {
            return await evaluateScaspAsync(base, scenario);
        } catch (error) {
            console.error("s(CASP) failed; the oracle answers:", error);
        }
    }
    return evaluate(base, scenario);
}

// A rules question, answered deterministically: the companion of the act it names, the case's
// facts as they were read, and the verdicts as blocks - each statement grouped by what happened
// to it, with its article and its why. No model restates what a solver decided; the steer block
// offers the facts that would decide the rest. `answered` is false when no companion exists.
async function answerRules(request: ScenarioRequest): Promise<{ blocks: Block[]; citations: Citation[]; answered: boolean }> {
    const { act, facts, asOf, open } = request;
    const row = await database.ruleDocument.findUnique({
        where: { language_number_position: { language: act.language, number: act.number, position: act.position } },
        select: {
            xml: true,
            language: true,
            number: true,
            position: true,
            Act: { select: { Text: { select: { Entry: { select: { title: true, date: true } } } } } },
        },
    });
    if (!row) {
        const known = await database.ruleDocument.findMany({ select: { language: true, number: true, position: true } });
        const list = known.map((entry) => `${entry.language}/${entry.number}/${entry.position}`).join(", ");
        return {
            blocks: [{ kind: "text", text: `No rules companion exists for act ${act.language}/${act.number}/${act.position}. Acts with one: ${list}.` }],
            citations: [],
            answered: false,
        };
    }
    const base = normalize(row.xml);
    const evaluation = await decide(base, { facts, asOf, open });
    const entry = row.Act.Text.Entry;
    const date = entry.date?.toISOString().slice(0, 10) ?? null;
    const view = evaluationView(act, evaluation, base.findings, { title: entry.title, date });
    const blocks: Block[] = [caseBlock(request), { kind: "evaluation", ...view, text: evaluationText(view) }];
    const steer = factsSteer(evaluation, open ?? []);
    if (steer) blocks.push(steer);
    return {
        blocks,
        citations: [{ language: row.language, issue: row.number, position: row.position, title: entry.title, date }],
        answered: true,
    };
}

// Every act with a rules companion, its title and the relations its norms speak of - the
// vocabulary a professional's question is read against.
async function companions(): Promise<Companion[]> {
    const rows = await database.ruleDocument.findMany({
        select: {
            xml: true,
            language: true,
            number: true,
            position: true,
            Act: { select: { Text: { select: { Entry: { select: { title: true, date: true } } } } } },
        },
        orderBy: [{ language: "asc" }, { number: "asc" }, { position: "asc" }],
    });
    return rows.map((row) => ({
        act: { language: row.language, number: row.number, position: row.position },
        title: row.Act.Text.Entry.title,
        date: row.Act.Text.Entry.date?.toISOString().slice(0, 10) ?? null,
        relations: relationVocabulary(normalize(row.xml)),
    }));
}

// POST /chat/conversations/:id/questions — SSE: the engine. The question arrives, is recorded,
// and what the corpus holds of it is found (retrieval), shown to a model under confinement, and
// the composed answer streams to the browser delta by delta — the exchange is kept in history by
// the server side, and the window reads, it does not write. A question carrying a scenario block,
// or describing a case against an act with a rules companion (read out of the words by
// services/chat/rules.ts), is answered by the rule evaluator instead (answerRules): a solver's
// verdicts, not a model's paraphrase. When retrieval holds nothing the refusal streams too,
// deliberately, with no model call behind it; the answer ends with an event carrying its
// citations. Not a JSON:API document: an event stream — data: {"text": …} deltas and
// data: {"block": …} blocks, then data: {"done": { messageId, citations, blocks }} once the
// answer is kept. The follow-up suggestions are proposed after that and arrive, when there are
// any, as one more data: {"block": …} before the stream closes - an answer never waits on them.
// A failure after the stream began arrives as data: {"failed": words} - words for the
// professional, never the provider's or the database's own - and is kept in history as an error
// block; before the stream began, a failure is a JSON:API error document.
//
// A question may carry `references` (texts of the corpus, or one article of an act) and `hints`
// (services/chat/scope.ts). With references the answer is drawn from them alone unless the hints
// widen it; a case is then read only against the referenced acts' companions. In a dossier's
// conversation a question that names neither inherits the dossier's pinned sources and standing
// hints. The scope is said back: a `scope` block on the question's message and, first, on the
// answer's - what it was drawn from is part of the answer.

// The conversations being answered right now: one question at a time in each, so two answers
// never interleave in one history. In this process's memory - the api runs as one.
const answering = new Set<string>();

const FAILED = "The answer could not be composed, and nothing was decided. Ask again.";

router.post(
    "/conversations/:id/questions",
    handler(async (request, response) => {
        const account = await claimed(request);
        const id = (request.params as Record<string, string>).id!;
        const conversation = await find(id, account);
        if (!conversation) throw new ApiError(404, "Not found", `No conversation "${id}"; conversations are listed with their ids at /chat/conversations.`);

        const data = (request.body ?? {}) as { data?: { type?: unknown; attributes?: unknown } };
        const documented = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
        const attributes = documented(data.data) && documented(data.data.attributes) ? data.data.attributes : undefined;
        const text = attributes !== undefined && typeof attributes.text === "string" ? attributes.text.trim() : "";
        if (!text) throw new ApiError(400, "Invalid document", "The body must carry a JSON:API document: { data: { type: \"chat-questions\", attributes: { text } } }.");
        if (text.length > QUESTION_CHARS) throw new ApiError(400, "Invalid document", `A question carries at most ${QUESTION_CHARS} characters; this one carries ${text.length}.`);

        // The scope: the question's own references and hints, or - named neither - its dossier's.
        const dossier = conversation.dossierId ? await findDossier(conversation.dossierId, account) : null;
        const sources = await sourcesOf(attributes!.references === undefined ? (dossier?.Sources ?? []).map(pinned) : attributes!.references);
        const hinted = attributes!.hints === undefined ? { hints: storedHints(dossier?.hints) } : readHints(attributes!.hints);
        if ("reason" in hinted) throw new ApiError(400, "Invalid document", hinted.reason);
        const hints = hinted.hints;
        const mode = scopeMode(sources, hints);
        const scope: Block | null = scoped(sources, hints) ? { kind: "scope", mode, sources, hints } : null;

        if (answering.has(conversation.id)) throw new ApiError(409, "Conflict", "This conversation is still answering its last question; ask again when it has.");

        answering.add(conversation.id);
        // The question as it was asked: its words, and the scope it was asked under.
        const asked: Block[] = scope ? [{ kind: "text", text }, scope] : [];
        const spoken = await database.chatMessage
            .create({
                data: {
                    conversationId: conversation.id,
                    role: "user",
                    text: asked.length ? blocksText(asked) : text,
                    ...(asked.length ? { blocks: asked as unknown as Prisma.InputJsonValue } : {}),
                    citations: Prisma.DbNull,
                },
            })
            .catch((error: unknown) => {
                answering.delete(conversation.id);
                throw error;
            });

        // The stream begins; from here failures travel inside it.
        response.writeHead(200, {
            "content-type": "text/event-stream; charset=utf-8",
            "cache-control": "no-cache",
            connection: "keep-alive",
        });
        const say = (payload: Record<string, unknown>) => response.write(`data: ${JSON.stringify(payload)}\n\n`);
        say({ messageId: spoken.id });
        // The answer opens with the scope it is drawn from.
        if (scope) say({ block: scope });

        try {
            const reading = readScenario(text);
            // The turns before this one: a follow-up ("revenue was 600k") builds on them.
            const earlier = (await messages(conversation.id)).filter((message) => message.id !== spoken.id);
            // The turns as they were said: a message's scope is its frame, not its words, and
            // must not crowd them out of what the reading can carry.
            const history = earlier.slice(-6).map((message) => {
                const said = readBlocks(message.blocks).filter((block) => block.kind !== "scope");
                return { role: message.role, text: said.length ? blocksText(said) : message.text };
            });
            // The case the conversation last decided on: a follow-up amends it.
            const prior = lastCase(earlier);
            let blocks: Block[] = [];
            let citations: Citation[] = [];
            let retrieval: { passages: number; refused: boolean } | null = null;
            let rules = reading.kind !== "none";
            let act: string | undefined;
            let answered = false;

            if (reading.kind === "invalid") {
                const block: Block = { kind: "text", text: `The scenario block could not be read: ${reading.reason}` };
                blocks = [block];
                say({ block });
            } else if (reading.kind === "scenario") {
                // A scenario block: the evaluator answers, its blocks streamed whole.
                act = `${reading.request.act.language}/${reading.request.act.number}/${reading.request.act.position}`;
                const ruled = await answerRules(reading.request);
                blocks = ruled.blocks;
                citations = ruled.citations;
                for (const block of blocks) say({ block });
                answered = ruled.answered;
            } else {
                // With references and no widening, a case is read only against the referenced
                // acts' companions: the scope binds the solver's answer as it binds the prose.
                const every = await companions();
                const known =
                    mode === "references"
                        ? every.filter((companion) =>
                              sources.some((source) => source.language === companion.act.language && source.issue === companion.act.number && source.position === companion.act.position),
                          )
                        : every;
                // Retrieval and the case reading run together: the reading only decides whether
                // the question describes a case against a companion act, and when it does not,
                // the ordinary confined answer takes the question.
                const [found, read] = await Promise.all([retrieve(text, { sources, hints }), readCase(text, history, known, `chat/${conversation.id}`, prior)]);
                // The date the question stands at decides a case that names none of its own.
                if (read.kind === "case" && hints.asOf && !read.request.asOf) read.request.asOf = hints.asOf;
                if (read.kind === "case") {
                    rules = true;
                    act = `${read.request.act.language}/${read.request.act.number}/${read.request.act.position}`;
                    const ruled = await answerRules(read.request);
                    blocks = ruled.blocks;
                    citations = ruled.citations;
                    for (const block of blocks) say({ block });
                    answered = ruled.answered;
                } else if (read.kind === "ambiguous") {
                    // A case whose act is not clear: ask which one, never guess.
                    rules = true;
                    const steer = actSteer(read.candidates, known);
                    blocks = [steer];
                    say({ block: steer });
                } else {
                    retrieval = { passages: found.passages.length, refused: found.passages.length === 0 };
                    if (found.passages.length === 0) {
                        const block: Block = { kind: "text", text: refusal(text, found.searched) };
                        blocks = [block];
                        say({ block });
                    } else {
                        // The prose streams as it is written; its block is the same text, whole,
                        // at the end, with the entries it cited as numbered references.
                        const said = await modelCall({
                            system: CONFINEMENT + confinedTo(found.mode),
                            prompt: `${numbered(found.passages)}\n\nQuestion: ${text}${noted(hints)}`,
                            subject: `chat/${conversation.id}`,
                            say: (delta) => say({ text: delta }),
                            timeoutMs: 300_000,
                        });
                        const picked = citedNumbers(said.text, found.passages);
                        blocks = [{ kind: "text", text: said.text, markdown: true }];
                        if (said.cut) {
                            // The provider stopped at its allowance: the prose may end mid-thought.
                            const cut: Block = { kind: "text", text: "The answer was cut short at the model's length limit; ask for the rest, or ask more narrowly." };
                            blocks.push(cut);
                            say({ block: cut });
                        }
                        if (picked.length) {
                            const references: Block = {
                                kind: "references",
                                entries: picked.map(({ n, passage }) => ({
                                    n,
                                    language: passage.language,
                                    issue: passage.issue,
                                    position: passage.position,
                                    title: passage.title,
                                    date: passage.date,
                                    ...(passage.eId ? { eId: passage.eId } : {}),
                                    ...(passage.label ? { label: passage.label } : {}),
                                })),
                            };
                            blocks.push(references);
                            say({ block: references });
                        }
                        citations = picked.map(({ passage }) => ({
                            language: passage.language,
                            issue: passage.issue,
                            position: passage.position,
                            title: passage.title,
                            date: passage.date,
                        }));
                        answered = true;
                    }
                }
            }

            // What the answer was drawn from leads it, in history as on the wire.
            if (scope) blocks = [scope, ...blocks];
            const kept = await database.chatMessage.create({
                data: {
                    conversationId: conversation.id,
                    role: "assistant",
                    text: blocksText(blocks),
                    blocks: blocks as unknown as Prisma.InputJsonValue,
                    citations: citations as unknown as Prisma.InputJsonValue,
                },
            });
            await database.chatConversation.update({ where: { id: conversation.id }, data: { updatedAt: new Date() } });
            if (conversation.dossierId) await database.chatDossier.update({ where: { id: conversation.dossierId }, data: { updatedAt: new Date() } });
            say({ done: { messageId: kept.id, citations, blocks } });
            answering.delete(conversation.id);
            // The question's shape, not its words: what was asked stays in the account's history.
            capture("chat question answered", account, {
                conversation: conversation.id,
                question_length: text.length,
                passages: retrieval?.passages ?? 0,
                citations: citations.length,
                refused: retrieval?.refused ?? false,
                rules,
                references: sources.length,
                scope: mode,
                dossier: conversation.dossierId !== null,
            });

            // What to ask next: an offer, never a claim, and never the answer's to wait on - it
            // is kept and said before this is proposed. Silence when the model cannot say.
            if (answered) {
                try {
                    const items = await suggest({ question: text, answer: blocksText(blocks), act, subject: `chat/${conversation.id}` });
                    if (items.length) {
                        const block: Block = { kind: "suggestions", items };
                        await database.chatMessage.update({ where: { id: kept.id }, data: { blocks: [...blocks, block] as unknown as Prisma.InputJsonValue } });
                        say({ block });
                    }
                } catch (error) {
                    console.error("the suggestions were not kept:", error);
                }
            }
        } catch (error) {
            console.error("the engine failed:", error);
            capture("chat question failed", account, { conversation: conversation.id, error: error instanceof Error ? error.message : String(error) });
            // Words for the professional: a failure that knows how to say itself, or a plain one.
            const words = error instanceof Spoken ? error.message : FAILED;
            const block: Block = { kind: "error", text: words };
            // The failure is part of the thread: history does not keep a question nothing answered.
            await database.chatMessage
                .create({
                    data: { conversationId: conversation.id, role: "assistant", text: words, blocks: [block] as unknown as Prisma.InputJsonValue, citations: Prisma.DbNull },
                })
                .catch((failure: unknown) => console.error("the failure was not kept:", failure));
            say({ failed: words });
        } finally {
            answering.delete(conversation.id);
            response.end();
        }
    }),
);

// DELETE /chat/conversations/:id: a conversation the professional is done with, its messages with
// it. The corpus keeps no copies: history is the account's own to keep or drop.
router.delete(
    "/conversations/:id",
    handler(async (request, response) => {
        const account = await claimed(request);
        const id = (request.params as Record<string, string>).id!;
        const conversation = await find(id, account);
        if (!conversation) throw new ApiError(404, "Not found", `No conversation "${id}"; conversations are listed with their ids at /chat/conversations.`);
        await database.chatConversation.delete({ where: { id: conversation.id } });
        response.status(204).end();
    }),
);

export default router;
