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

// The realm's public signing keys. The address is the realm's OIDC discovery document — jose
// reads it, follows the jwks_uri it names (Keycloak serves the keys at protocol/openid-connect/certs,
// not at .well-known/jwks.json), and refreshes the set as Keycloak rotates its keys. Keycloak's
// discovery issuer is also the issuer this verifier enforces, so the document proves the realm
// and the keys in one address.
const DISCOVERY = createRemoteJWKSet(new URL(`${ISSUER}/.well-known/openid-configuration`));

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

// Reads and verifies the request's Authorization: Bearer … — the account behind the words,
// null when there is nothing proven to be had.
export async function who(request: Request): Promise<Account | null> {
    const header = request.headers.authorization;
    const token = header?.startsWith("Bearer ") ? header.slice("Bearer ".length).trim() : undefined;
    if (!token) return null;

    try {
        const { payload } = await jwtVerify(token, DISCOVERY, { issuer: ISSUER });
        const claims = payload as Claims;
        const roles = [
            ...(claims.realm_access?.roles ?? []),
            ...Object.values(claims.resource_access ?? {}).flatMap((client) => client.roles ?? []),
        ];
        return { subject: claims.sub, roles };
    } catch {
        // A token that does not verify — wrong key, wrong issuer, expired, mangled — proves
        // nothing, and nothing is what a surface should act on.
        return null;
    }
}
