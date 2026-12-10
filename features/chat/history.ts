import { API } from "../../services/api";
import { readBlocks } from "../../services/chat/blocks";
import type { Block } from "../../services/chat/blocks";
import type { Hints, Source } from "../../services/chat/scope";

// The window's history, kept by the api (resources/chat.ts) — and proven, not claimed, since
// the identity's half landed: every call carries the signed-in user's access token
// (Authorization: Bearer …), the api verifies it and takes the account from it, and the
// professional role decides the door. The client holds no opinions about who it is beyond the
// token it can present.

// A citation as history stores it and the window renders it: the entry the answer stood on.
export interface Citation {
    language: string;
    issue: string;
    position: number;
    title: string | null;
    date: string | null;
}

// A conversation as the list shows it, and as it reloads with its messages.
export interface Conversation {
    id: string;
    attributes: { title: string; dossier: string | null; createdAt: string; updatedAt: string };
}

// A dossier as the workbench shows it: one matter - its name, the hints its questions are asked
// under, the sources pinned to it, and how many conversations it holds.
export interface Pin extends Source {
    id: string;
}

export interface Dossier {
    id: string;
    attributes: { title: string; hints: Hints; sources: Pin[]; conversations: number; createdAt: string; updatedAt: string };
}

// What a question is asked under: undefined leaves the dossier's own to apply.
export interface Scope {
    references?: Source[];
    hints?: Hints;
}

export interface Exchange {
    id: string;
    role: "user" | "assistant";
    text: string;
    blocks: Block[];
    citations: Citation[];
    createdAt: string;
}

// A failed call says its api detail, or its status.
async function trouble(response: Response): Promise<Error> {
    const body = await response.json().catch(() => ({}));
    return new Error(body?.errors?.[0]?.detail ?? `The api refused: ${response.status}`);
}

// The window's word to the api, over the caller's credentials.
const saying = (token: string) => ({ Authorization: `Bearer ${token}`, Accept: "application/vnd.api+json" });

async function post(path: string, token: string, data: Record<string, unknown>, method = "POST"): Promise<{ json: () => Promise<any> }> {
    const response = await fetch(new URL(path, API), {
        method,
        headers: { ...saying(token), "Content-Type": "application/json" },
        body: JSON.stringify({ data }),
    });
    if (!response.ok) throw await trouble(response);
    return response;
}

// The conversations list: the caller's own, recently spoken in first - a dossier's, or (null)
// the ones outside any.
export async function listConversations(token: string, dossier: string | null): Promise<Conversation[]> {
    const url = new URL("/chat/conversations", API);
    url.search = new URLSearchParams({ "page[size]": "50", "filter[dossier]": dossier ?? "none" }).toString();
    const response = await fetch(url, { headers: saying(token) });
    if (!response.ok) throw await trouble(response);
    const page = await response.json();
    return page.data;
}

// One conversation with its messages: the history the window recreates its thread from.
export async function readConversation(token: string, id: string): Promise<{ title: string; messages: Exchange[] }> {
    const response = await fetch(new URL(`/chat/conversations/${id}`, API), { headers: saying(token) });
    if (!response.ok) throw await trouble(response);
    const document = await response.json();
    return {
        title: document.data.attributes.title,
        messages: document.data.attributes.messages.map((message: Exchange) => ({ ...message, blocks: readBlocks(message.blocks) })),
    };
}

// The window opens a conversation: its title is the first question's first words.
export async function createConversation(token: string, title: string, dossier: string | null): Promise<string> {
    const response = await post("/chat/conversations", token, { type: "chat-conversations", attributes: { title, ...(dossier ? { dossier } : {}) } });
    const document = await response.json();
    return document.data.id;
}

// A conversation filed: moved into a dossier, or (null) out of any.
export async function moveConversation(token: string, id: string, dossier: string | null): Promise<void> {
    await post(`/chat/conversations/${id}`, token, { type: "chat-conversations", attributes: { dossier } }, "PATCH");
}

// The dossiers: the caller's own, recently worked in first.
export async function listDossiers(token: string): Promise<Dossier[]> {
    const url = new URL("/chat/dossiers", API);
    url.search = new URLSearchParams({ "page[size]": "100" }).toString();
    const response = await fetch(url, { headers: saying(token) });
    if (!response.ok) throw await trouble(response);
    return (await response.json()).data;
}

export async function createDossier(token: string, title: string): Promise<Dossier> {
    const response = await post("/chat/dossiers", token, { type: "chat-dossiers", attributes: { title } });
    return (await response.json()).data;
}

// A dossier renamed, or its standing hints replaced whole.
export async function updateDossier(token: string, id: string, changes: { title?: string; hints?: Hints }): Promise<Dossier> {
    const response = await post(`/chat/dossiers/${id}`, token, { type: "chat-dossiers", attributes: changes }, "PATCH");
    return (await response.json()).data;
}

export async function deleteDossier(token: string, id: string): Promise<void> {
    const response = await fetch(new URL(`/chat/dossiers/${id}`, API), { method: "DELETE", headers: saying(token) });
    if (!response.ok) throw await trouble(response);
}

// A text of the corpus - or one article of its act - pinned to a dossier; the api names it.
export async function pinSource(token: string, id: string, source: Source): Promise<Dossier> {
    const attributes = { language: source.language, issue: source.issue, position: source.position, ...(source.eId ? { eId: source.eId } : {}) };
    const response = await post(`/chat/dossiers/${id}/sources`, token, { type: "chat-dossier-sources", attributes });
    return (await response.json()).data;
}

export async function unpinSource(token: string, id: string, pin: string): Promise<Dossier> {
    const response = await fetch(new URL(`/chat/dossiers/${id}/sources/${pin}`, API), { method: "DELETE", headers: saying(token) });
    if (!response.ok) throw await trouble(response);
    return (await response.json()).data;
}

// One exchange, streamed as it is composed: the record of the question first, then the deltas
// of the prose, then the structured blocks of the answer (a rule evaluation, its steering, the
// references it cited, suggestions), then the end - its message id in history, the citations
// it stands on, and the blocks whole. A failure names itself. The window reads; the server
// writes every part of the exchange.
export type Events =
    | { messageId: string }
    | { text: string }
    | { block: Block }
    | { done: { messageId: string; citations: Citation[]; blocks?: Block[] } }
    | { failed: string };

// Ask the engine: one question into the conversation, and the answer arrives as events while it
// composes — `on` sees each piece of it, and the end of it.
export async function ask(token: string, id: string, question: string, scope: Scope, on: (event: Events) => void): Promise<void> {
    const response = await fetch(new URL(`/chat/conversations/${id}/questions`, API), {
        method: "POST",
        headers: { ...saying(token), "Content-Type": "application/json" },
        body: JSON.stringify({
            data: {
                type: "chat-questions",
                attributes: {
                    text: question,
                    // Only the address travels: what a source is called is the corpus's to say.
                    ...(scope.references
                        ? { references: scope.references.map(({ language, issue, position, eId }) => ({ language, issue, position, ...(eId ? { eId } : {}) })) }
                        : {}),
                    ...(scope.hints ? { hints: scope.hints } : {}),
                },
            },
        }),
    });
    if (!response.ok || !response.body) throw await trouble(response);

    const reader = response.body.getReader();
    // One decoder for the whole stream: a character split across two chunks is held until its
    // other half arrives, instead of arriving broken.
    const decoder = new TextDecoder();
    let buffer = "";
    for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let boundary: number;
        while ((boundary = buffer.indexOf("\n\n")) !== -1) {
            const lines = buffer.slice(0, boundary).split("\n");
            buffer = buffer.slice(boundary + 2);
            for (const line of lines) {
                if (!line.startsWith("data:")) continue;
                on(JSON.parse(line.slice(5).trim()) as Events);
            }
        }
    }
}

// A conversation the professional is done with; its messages go with it.
export async function deleteConversation(token: string, id: string): Promise<void> {
    const response = await fetch(new URL(`/chat/conversations/${id}`, API), { method: "DELETE", headers: saying(token) });
    if (!response.ok) throw await trouble(response);
}
