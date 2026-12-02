import { API } from "../../services/api";

// The window's history, kept by the api (resources/chat.ts) under the trust a FlagDecision's `by`
// carries: the account (`subject`, the identity's `sub`) is stated here, the client, until the api
// verifies tokens — then the claim becomes proof and these calls keep working, unchanged.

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
    citations: Citation[];
    createdAt: string;
}

// A failed call says its api detail, or its status; the window shows it and keeps its thread.
async function trouble(response: Response): Promise<Error> {
    const body = await response.json().catch(() => ({}));
    return new Error(body?.errors?.[0]?.detail ?? `The api refused: ${response.status}`);
}

// The claimed account rides along every call: ?subject=… on every route of the surface.
const riding = (subject: string) => `subject=${encodeURIComponent(subject)}`;

async function post(path: string, data: Record<string, unknown>): Promise<{ json: () => Promise<any> }> {
    const response = await fetch(new URL(path, API), {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/vnd.api+json" },
        body: JSON.stringify({ data }),
    });
    if (!response.ok) throw await trouble(response);
    return response;
}

// The conversations list: the claimer's, recently spoken in first.
export async function listConversations(subject: string): Promise<Conversation[]> {
    const url = new URL("/chat/conversations", API);
    url.search = new URLSearchParams({ subject, "page[size]": "50" }).toString();
    const response = await fetch(url, { headers: { Accept: "application/vnd.api+json" } });
    if (!response.ok) throw await trouble(response);
    const page = await response.json();
    return page.data;
}

// One conversation with its messages: the history the window recreates its thread from.
export async function readConversation(subject: string, id: string): Promise<{ title: string; messages: Exchange[] }> {
    const url = new URL(`/chat/conversations/${id}`, API);
    url.search = new URLSearchParams({ subject }).toString();
    const response = await fetch(url, { headers: { Accept: "application/vnd.api+json" } });
    if (!response.ok) throw await trouble(response);
    const document = await response.json();
    return { title: document.data.attributes.title, messages: document.data.attributes.messages };
}

// The window opens a conversation: its title is the first question's first words.
export async function createConversation(subject: string, title: string): Promise<string> {
    const response = await post(`/chat/conversations?${riding(subject)}`, { type: "chat-conversations", attributes: { title } });
    const document = await response.json();
    return document.data.id;
}

// The exchange is recorded as it happens: the question first, then — when the answer is composed
// its words and its citations. The engine writes the same route when it lands.
export async function recordExchange(subject: string, id: string, exchange: { role: "user" | "assistant"; text: string; citations?: Citation[] }): Promise<void> {
    await post(`/chat/conversations/${id}/messages?${riding(subject)}`, {
        type: "chat-messages",
        attributes: { role: exchange.role, text: exchange.text, ...(exchange.citations ? { citations: exchange.citations } : {}) },
    });
}

// A conversation the professional is done with; its messages go with it.
export async function deleteConversation(subject: string, id: string): Promise<void> {
    const response = await fetch(new URL(`/chat/conversations/${id}?${riding(subject)}`, API), { method: "DELETE" });
    if (!response.ok) throw await trouble(response);
}
