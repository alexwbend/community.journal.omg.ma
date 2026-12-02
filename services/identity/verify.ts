import type { Request } from "express";
import { createRemoteJWKSet, jwtVerify } from "jose";

// The api's half of identity: verifying the tokens the application's signed-in users carry.
// Keycloak signs them; the public keys live on the realm's well-known address; the important
// words on one are who it is for (`sub`, the account a surface acts on) and what it allows (the
// realm roles, and the client's roles, exactly as useSession reads them on the other side).
// Until this existed the api trusted whoever asked — a flag decision's `by` was a claim — and
// the chat surface held to the same trust. The verifier is deliberately narrow: signature
// against the realm's keys, issuer, expiry, roles. No audience claim is enforced, because
// Keycloak mints its public clients' access tokens without one; the signature and the issuer
// are the wall here.

const ADDRESS = process.env.IDENTITY_URL;
const REALM = process.env.IDENTITY_REALM;

// The api boots only when it can prove who asks: a missing identity configuration is a
// misconfiguration, not a degraded mode.
if (!ADDRESS || !REALM) {
    throw new Error("IDENTITY_URL and IDENTITY_REALM are required: this api must be able to verify who asks.");
}

const ISSUER = `${ADDRESS}/realms/${REALM}`;

// The realm's public signing keys, at Keycloak's stable address (the OIDC discovery document
// names it as its jwks_uri; jose takes the address directly — it does not follow discovery
// itself), fetched as needed and refreshed by jose as Keycloak rotates its keys.
const KEYS = createRemoteJWKSet(new URL(`${ISSUER}/protocol/openid-connect/certs`));

export interface Account {
    // The account a surface acts on, once proven.
    subject: string;
    // The roles this account carries: realm roles, and the client's roles, as useSession
    // reads them on the other side.
    roles: string[];
}

// A signed token's claims, as far as this api cares for them.
interface Claims {
    sub: string;
    realm_access?: { roles?: string[] };
    resource_access?: Record<string, { roles?: string[] }>;
}

// Reads and verifies the request's Authorization: Bearer … — the account behind the words, or
// the refusal that says why there is none to be had. The reason travels to the caller (and
// into the 401 a surface shows): silent refusals cannot be debugged from a distance.
export type Presentation = { account: Account } | { refusal: string };

export async function presentation(request: Request): Promise<Presentation> {
    const header = request.headers.authorization;
    if (header === undefined) return { refusal: "no Authorization header reached the api" };
    const token = header.startsWith("Bearer ") ? header.slice("Bearer ".length).trim() : "";
    if (!token) return { refusal: "the Authorization header carries no token" };

    try {
        const { payload } = await jwtVerify(token, KEYS, { issuer: ISSUER });
        const claims = payload as Claims;
        const roles = [
            ...(claims.realm_access?.roles ?? []),
            ...Object.values(claims.resource_access ?? {}).flatMap((client) => client.roles ?? []),
        ];
        return { account: { subject: claims.sub, roles } };
    } catch (error) {
        // A token that does not verify — wrong key, wrong issuer, expired, mangled — proves
        // nothing, and nothing is what a surface should act on; the api's operators still get
        // the reason on their terminal.
        console.error("refused a token:", error);
        return { refusal: `the token did not verify (${error instanceof Error ? error.message : String(error)})` };
    }
}
