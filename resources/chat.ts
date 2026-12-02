import express from "express";
import database from "../services/database";
import { Prisma } from "../services/database/client/client";
import { presentation } from "../services/identity/verify";
import { ApiError, DEFAULT_SIZE, MAX_SIZE, badParameter, group, handler, integer, paging, send, sorting } from "./jsonapi";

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

// A message's citations, as the window renders them: an array of entries — every one carrying
// the language, issue and position that name it in the corpus. Anything else is refused.
function citations(value: unknown): Prisma.InputJsonValue | null {
    if (value === null || value === undefined) return null;
    if (!Array.isArray(value)) throw new ApiError(400, "Invalid document", "citations are the entries the answer stood on: an array, null when none.");
    for (const entry of value) {
        if (typeof entry !== "object" || entry === null || Array.isArray(entry)) {
            throw new ApiError(400, "Invalid document", "A citation is an entry of the corpus.");
        }
        const { language, issue, position, title } = entry as Record<string, unknown>;
        const titled = title === undefined || title === null || typeof title === "string";
        if (typeof language !== "string" || typeof issue !== "string" || typeof position !== "number" || !titled) {
            throw new ApiError(400, "Invalid document", "A citation carries its entry: language, issue, position, title (a string or null).");
        }
    }
    return value as Prisma.InputJsonValue;
}

// POST /chat/conversations/:id/messages: the exchange's other half is recorded — the question
// and, when the answer is composed, the answer with the entries it stood on. The window writes
// in the mock era; the engine writes when it lands, same route, same proof of who.
router.post(
    "/conversations/:id/messages",
    handler(async (request, response) => {
        const account = await claimed(request);
        const id = (request.params as Record<string, string>).id!;
        const conversation = await find(id, account);
        if (!conversation) throw new ApiError(404, "Not found", `No conversation "${id}"; conversations are listed with their ids at /chat/conversations.`);

        const data = (request.body ?? {}) as { data?: { type?: unknown; attributes?: unknown } };
        if (data.data === undefined || typeof data.data !== "object" || Array.isArray(data.data)) {
            throw new ApiError(400, "Invalid document", "The body must carry a JSON:API document: { data: { type, attributes } }.");
        }
        const message = data.data as Record<string, unknown>;
        if (message.type !== "chat-messages") {
            throw new ApiError(400, "Invalid document", 'A message document\'s type is "chat-messages".');
        }
        if (typeof message.attributes !== "object" || message.attributes === null || Array.isArray(message.attributes)) {
            throw new ApiError(400, "Invalid document", "A message document carries its attributes: role, text, citations.");
        }
        const attributes = message.attributes as Record<string, unknown>;
        if (attributes.role !== "user" && attributes.role !== "assistant") {
            throw new ApiError(400, "Invalid document", 'A message\'s role is "user" or "assistant".');
        }
        if (typeof attributes.text !== "string" || !attributes.text.trim()) {
            throw new ApiError(400, "Invalid document", "A message is its text.");
        }

        const row = await database.chatMessage.create({
            data: { conversationId: conversation.id, role: attributes.role, text: attributes.text, citations: citations(attributes.citations) ?? Prisma.DbNull },
        });
        await database.chatConversation.update({ where: { id: conversation.id }, data: { updatedAt: new Date() } });

        response.set("Location", `${path(conversation)}/messages/${row.id}`);
        send(
            response,
            {
                data: {
                    type: "chat-messages",
                    id: row.id,
                    attributes: { role: row.role, text: row.text, citations: row.citations ?? [], createdAt: row.createdAt },
                    relationships: { conversation: { data: { type: "chat-conversations", id: conversation.id }, links: { related: path(conversation) } } },
                    links: { self: path(conversation) },
                },
            },
            201,
        );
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
