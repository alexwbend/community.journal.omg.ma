import posthog from "posthog-js";
import { useEffect, useRef } from "react";
import { useSession } from "../identity";

// The application's half of product analytics (the api's is services/analytics/server.ts). Off
// without VITE_POSTHOG_KEY, so development reports nothing unless asked to.
const KEY = import.meta.env.VITE_POSTHOG_KEY as string | undefined;
const HOST = (import.meta.env.VITE_POSTHOG_HOST as string | undefined) ?? "https://us.i.posthog.com";

if (KEY) {
    posthog.init(KEY, {
        api_host: HOST,
        // A page view per route change: the application is one page to the browser.
        capture_pageview: "history_change",
        capture_pageleave: true,
        autocapture: true,
        // Recordings mask what is typed (search terms, the chat's questions).
        session_recording: { maskAllInputs: true },
        person_profiles: "identified_only",
    });
}

interface Claims {
    sub?: string;
    name?: string;
    preferred_username?: string;
    email?: string;
}

// Ties the browser's events to the signed-in account: its id, name, email and roles, as the
// identity server states them. Signing out starts a new anonymous visitor.
export function Identify() {
    const { identity, checking, signedIn, backoffice, professional } = useSession();
    const identified = useRef<string | null>(null);

    useEffect(() => {
        if (!KEY || checking) return;
        const claims = (identity ?? {}) as Claims;
        if (signedIn && claims.sub) {
            if (identified.current === claims.sub) return;
            posthog.identify(claims.sub, {
                name: claims.name ?? claims.preferred_username,
                email: claims.email,
                username: claims.preferred_username,
                backoffice,
                professional,
            });
            identified.current = claims.sub;
        } else if (identified.current) {
            posthog.reset();
            identified.current = null;
        }
    }, [checking, signedIn, identity, backoffice, professional]);

    return null;
}
