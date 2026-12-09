import type { NextFunction, Request, Response } from "express";
import { decodeJwt } from "jose";
import { PostHog } from "posthog-node";

// The api's half of product analytics: one event per request it answers, and the chat's own
// events, sent to the PostHog project the application reports to. Off without POSTHOG_KEY (local
// development, tests): every call below is then a no-op.
const KEY = process.env.POSTHOG_KEY;
const HOST = process.env.POSTHOG_HOST ?? "https://us.i.posthog.com";

export const posthog = KEY ? new PostHog(KEY, { host: HOST, flushAt: 50, flushInterval: 10_000 }) : null;

// Who is asking, for attribution only: the token's subject, read without verification. Whether a
// request is allowed is decided by services/identity/verify.ts, never here; a forged token at worst
// mislabels an analytics event.
function subject(request: Request): string | undefined {
    const header = request.headers.authorization;
    if (!header?.startsWith("Bearer ")) return undefined;
    try {
        return decodeJwt(header.slice("Bearer ".length).trim()).sub;
    } catch {
        return undefined;
    }
}

export function capture(event: string, distinctId: string | undefined, properties: Record<string, unknown> = {}) {
    if (!posthog) return;
    posthog.capture({
        event,
        distinctId: distinctId ?? "api-anonymous",
        // Anonymous calls (scripts, the explorer signed out) make events, not people.
        properties: distinctId ? properties : { ...properties, $process_person_profile: false },
    });
}

// "api request": method, the path without its query (read when the request starts: express
// rewrites it while routing), the status, how long it took.
export function requests(request: Request, response: Response, next: NextFunction) {
    if (!posthog) return next();
    const started = performance.now();
    const path = request.originalUrl.split("?")[0];
    response.on("finish", () => {
        capture("api request", subject(request), {
            method: request.method,
            path,
            status: response.statusCode,
            duration_ms: Math.round(performance.now() - started),
            $ip: request.headers["x-forwarded-for"]?.toString().split(",")[0]?.trim() ?? request.socket.remoteAddress,
        });
    });
    next();
}

export async function shutdown() {
    await posthog?.shutdown();
}
