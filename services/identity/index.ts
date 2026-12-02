import { useAuthentication } from "integration.identity.mathematikoi.co";

export const BACKOFFICE_ROLE: string = import.meta.env.VITE_BACKOFFICE_ROLE || "administrator";
export const PROFESSIONAL_ROLE: string = import.meta.env.VITE_PROFESSIONAL_ROLE || "professional";

// Session state, read from the identity package's keycloak-js instance.
// `checking`: the silent session check has not finished; `backoffice`: the user holds BACKOFFICE_ROLE,
// as a realm role or as a role of this app's client; `professional`: the user holds
// PROFESSIONAL_ROLE, the chat's membership, the same way.
export function useSession() {
    const { client, identity } = useAuthentication();
    const clientId = import.meta.env.VITE_IDENTITY_CLIENT_ID as string;
    const signedIn = Boolean(identity) && Boolean(client.authenticated);
    const backoffice =
        signedIn && (client.hasRealmRole(BACKOFFICE_ROLE) || client.hasResourceRole(BACKOFFICE_ROLE, clientId));
    const professional =
        signedIn && (client.hasRealmRole(PROFESSIONAL_ROLE) || client.hasResourceRole(PROFESSIONAL_ROLE, clientId));
    return { client, identity, checking: identity === undefined, signedIn, backoffice, professional };
}
