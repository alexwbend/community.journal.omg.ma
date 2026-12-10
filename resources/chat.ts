import express from "express";
import database from "../services/database";
import { Prisma } from "../services/database/client/client";
import { presentation } from "../services/identity/verify";
import { CONFINEMENT, cited, numbered, refusal, retrieve } from "../services/chat/retrieval";
import { compose as modelCall } from "../services/chat/model";
import { evaluate, evaluateScasp, normalize, readScenario, renderEvaluation, scaspAvailable } from "../core/services/evaluate";
import type { ScenarioReading } from "../core/services/evaluate";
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
const router = express.Router();

const SORTS = ["updated"] as const;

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
        attributes: { title: conversation.title, createdAt: conversation.createdAt, updatedAt: conversation.updatedAt },
        links: { self: path(conversation) },
    };
}

// GET /chat/conversations: the account's conversations, recently spoken in first.
router.get(
    "/conversations",
    handler(async (request, response) => {
        const unknown = Object.keys(request.query).find((name) => !["page", "sort"].includes(name));
        if (unknown) throw badParameter(unknown, `Unknown query parameter "${unknown}"; expected page[...] or sort.`);

        const account = await claimed(request);
        const page = group(request.query, "page", ["number", "size"]);
        const number = integer("page[number]", page.number, 1);
        const size = integer("page[size]", page.size, DEFAULT_SIZE, MAX_SIZE);
        const orderBy = sorting(request.query, SORTS, "-updated").map(
            ([field, direction]) => ({ [field === "updated" ? "updatedAt" : "createdAt"]: direction }) as Prisma.ChatConversationOrderByWithRelationInput,
        );

        const where: Prisma.ChatConversationWhereInput = { subject: account };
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

// POST /chat/conversations: the window opens a conversation; its title is the first question's
// first words, as the client sends it.
router.post(
    "/conversations",
    handler(async (request, response) => {
        const account = await claimed(request);
        const data = (request.body ?? {}) as { data?: { type?: unknown; attributes?: unknown } };
        if (data.data === undefined || typeof data.data !== "object" || Array.isArray(data.data)) {
            throw new ApiError(400, "Invalid document", "The body must carry a JSON:API document: { data: { type, attributes } }.");
        }
        const conversation = data.data as Record<string, unknown>;
        if (conversation.type !== "chat-conversations") {
            throw new ApiError(400, "Invalid document", 'A conversation document\'s type is "chat-conversations".');
        }
        if (typeof conversation.attributes !== "object" || conversation.attributes === null || Array.isArray(conversation.attributes)) {
            throw new ApiError(400, "Invalid document", "A conversation document carries its attributes: { data: { type, attributes } }.");
        }
        const attributes = conversation.attributes as Record<string, unknown>;
        if (typeof attributes.title !== "string" || !attributes.title.trim()) {
            throw new ApiError(400, "Invalid document", "A conversation needs a title: its first question's first words.");
        }

        const row = await database.chatConversation.create({ data: { subject: account, title: attributes.title.trim() } });
        response.set("Location", path(row));
        send(response, { data: resource(row), links: { self: path(row) } }, 201);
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
                    createdAt: row.createdAt,
                    updatedAt: row.updatedAt,
                    messages: spoken.map((message) => ({
                        id: message.id,
                        role: message.role,
                        text: message.text,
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

// A question that carries a scenario is answered by the rule evaluator, deterministically:
// the companion of the act it names, the scenario's facts, and the verdicts rendered with their
// why. The s(CASP) backend runs when the machine has it; the oracle is the reference fallback,
// and the rendered answer names the backend that spoke. No model restates what a solver decided.
async function answerRules(reading: Exclude<ScenarioReading, { kind: "none" }>): Promise<{ text: string; citations: Citation[] }> {
    if (reading.kind === "invalid") {
        return { text: `The scenario block could not be read: ${reading.reason}`, citations: [] };
    }
    const { act, facts, asOf, open } = reading.request;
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
        return { text: `No rules companion exists for act ${act.language}/${act.number}/${act.position}; /rules lists the acts that have one.`, citations: [] };
    }
    const base = normalize(row.xml);
    const evaluation = scaspAvailable() ? evaluateScasp(base, { facts, asOf, open }) : evaluate(base, { facts, asOf, open });
    const entry = row.Act.Text.Entry;
    return {
        text: renderEvaluation(act, evaluation, base.findings),
        citations: [{ language: row.language, issue: row.number, position: row.position, title: entry.title, date: entry.date?.toISOString().slice(0, 10) ?? null }],
    };
}

// POST /chat/conversations/:id/questions — SSE: the engine. The question arrives, is recorded,
// and what the corpus holds of it is found (retrieval), shown to a model under confinement, and
// the composed answer streams to the browser delta by delta — the exchange is kept in history by
// the server side, and the window reads, it does not write. A question carrying a scenario block
// is answered by the rule evaluator instead (answerRules): a solver's verdicts, not a model's
// paraphrase. When retrieval holds nothing the refusal streams too, deliberately, with no model
// call behind it; the answer ends with an event carrying its citations. Not a JSON:API document:
// an event stream — data: {"text": …} deltas, ending with data: {"done": { messageId,
// citations }}. A failure after the stream began arrives as data: {"failed": detail}; before it
// began, as a JSON:API error document.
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

        const spoken = await database.chatMessage.create({
            data: { conversationId: conversation.id, role: "user", text, citations: Prisma.DbNull },
        });

        // The stream begins; from here failures travel inside it.
        response.writeHead(200, {
            "content-type": "text/event-stream; charset=utf-8",
            "cache-control": "no-cache",
            connection: "keep-alive",
        });
        const say = (payload: Record<string, unknown>) => response.write(`data: ${JSON.stringify(payload)}\n\n`);
        say({ messageId: spoken.id });

        try {
            const reading = readScenario(text);
            let full: { text: string };
            let citations: Citation[];
            let retrieval: { passages: number; refused: boolean } | null = null;
            if (reading.kind !== "none") {
                // A rule question: the evaluator answers, and its answer streams as one delta.
                const ruled = await answerRules(reading);
                full = { text: ruled.text };
                citations = ruled.citations;
                say({ text: ruled.text });
            } else {
                const found = await retrieve(text);
                retrieval = { passages: found.passages.length, refused: found.passages.length === 0 };
                full = found.passages.length > 0
                    ? await modelCall({
                          system: CONFINEMENT,
                          prompt: `${numbered(found.passages)}\n\nQuestion: ${text}`,
                          subject: `chat/${conversation.id}`,
                          say: (delta) => say({ text: delta }),
                      })
                    : { text: refusal(text, found.searched) };
                citations = (found.passages.length > 0 ? cited(full.text, found.passages) : found.passages).map((passage) => ({
                    language: passage.language,
                    issue: passage.issue,
                    position: passage.position,
                    title: passage.title,
                    date: passage.date,
                }));
            }
            const answered = await database.chatMessage.create({
                data: { conversationId: conversation.id, role: "assistant", text: full.text, citations: citations as unknown as Prisma.InputJsonValue },
            });
            await database.chatConversation.update({ where: { id: conversation.id }, data: { updatedAt: new Date() } });
            say({ done: { messageId: answered.id, citations } });
            // The question's shape, not its words: what was asked stays in the account's history.
            capture("chat question answered", account, {
                conversation: conversation.id,
                question_length: text.length,
                passages: retrieval?.passages ?? 0,
                citations: citations.length,
                refused: retrieval?.refused ?? false,
                rules: reading.kind !== "none",
            });
        } catch (error) {
            console.error("the engine failed:", error);
            capture("chat question failed", account, { conversation: conversation.id, error: error instanceof Error ? error.message : String(error) });
            say({ failed: error instanceof Error ? error.message : String(error) });
        } finally {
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
