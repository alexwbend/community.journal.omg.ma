import { API } from "../../services/api";
import { readBlocks } from "../../services/chat/blocks";
import type { Block } from "../../services/chat/blocks";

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
    attributes: { title: string; createdAt: string; updatedAt: string };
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

async function post(path: string, token: string, data: Record<string, unknown>): Promise<{ json: () => Promise<any> }> {
    const response = await fetch(new URL(path, API), {
        method: "POST",
        headers: { ...saying(token), "Content-Type": "application/json" },
        body: JSON.stringify({ data }),
    });
    if (!response.ok) throw await trouble(response);
    return response;
}

// The conversations list: the caller's own, recently spoken in first.
export async function listConversations(token: string): Promise<Conversation[]> {
    const url = new URL("/chat/conversations", API);
    url.search = new URLSearchParams({ "page[size]": "50" }).toString();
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
export async function createConversation(token: string, title: string): Promise<string> {
    const response = await post("/chat/conversations", token, { type: "chat-conversations", attributes: { title } });
    const document = await response.json();
    return document.data.id;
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
export async function ask(token: string, id: string, question: string, on: (event: Events) => void): Promise<void> {
    const response = await fetch(new URL(`/chat/conversations/${id}/questions`, API), {
        method: "POST",
        headers: { ...saying(token), "Content-Type": "application/json" },
        body: JSON.stringify({ data: { type: "chat-questions", attributes: { text: question } } }),
    });
    if (!response.ok || !response.body) throw await trouble(response);

    const reader = response.body.getReader();
    let buffer = "";
    for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += new TextDecoder().decode(value, { stream: true });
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
