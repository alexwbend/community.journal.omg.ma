import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AuthenticationProvider } from "integration.identity.mathematikoi.co";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Navigate, Routes, Route, useLocation, useParams } from "react-router";
import "./index.css";
import "./services/i18n";

import ThemeProvider from "./services/theme";
import { Identify } from "./services/analytics";
import Landing from "./features/landing";
import Research from "./features/research";
import ResearchProject from "./features/research/Project";
import Datasets from "./features/datasets";
import Coverage from "./features/coverage";
import Whitepaper from "./features/whitepaper";
import Chat from "./features/chat";
import ExplorerLayout from "./features/explorer/Layout";
import Explorer from "./features/explorer";
import ExplorerSearch from "./features/explorer/Search";
import ExplorerIssue from "./features/explorer/Issue";
import ExplorerText from "./features/explorer/Text";
import BackofficeLayout from "./features/backoffice/Layout";
import Guard from "./features/backoffice/Guard";
import Backoffice from "./features/backoffice/Home";
import Documents from "./features/backoffice/documents";
import Document from "./features/backoffice/documents/document";
import Gazette from "./features/backoffice/gazette";
import Issue from "./features/backoffice/gazette/issue";
import Entries from "./features/backoffice/entries";
import Texts from "./features/backoffice/texts";
import Registry from "./features/backoffice/registry";
import Akns from "./features/backoffice/akns";
import Ontology from "./features/backoffice/ontology";
import Rules from "./features/backoffice/rules";
import Pipeline from "./features/backoffice/pipeline";
import Steering from "./features/backoffice/steering";
import Bench from "./features/backoffice/bench";
import Notebooks from "./features/backoffice/notebooks";
import Text from "./features/backoffice/texts/Text";
import Flags from "./features/backoffice/flags";
import ResearchProjects from "./features/backoffice/research";
import Regulatory from "./features/backoffice/regulatory";
import NotFound from "./features/NotFound";

function Application() {
  return (
    <Routes>
      <Route path="/" element={<Landing />} />
      <Route path="/research" element={<Research />} />
      <Route path="/research/:id" element={<ResearchProject />} />
      <Route path="/datasets" element={<Datasets />} />
      <Route path="/coverage" element={<Coverage />} />
      <Route path="/whitepaper" element={<Whitepaper />} />
      <Route path="/chat" element={<Chat />} />
      <Route path="/explorer" element={<ExplorerLayout />}>
        <Route index element={<Explorer />} />
        <Route path="search" element={<ExplorerSearch />} />
        <Route path=":language/:number" element={<ExplorerIssue />} />
        <Route path=":language/:number/:position" element={<ExplorerText />} />
      </Route>
      <Route path="/backoffice" element={<Guard />}>
        <Route element={<BackofficeLayout />}>
          <Route index element={<Backoffice />} />
          <Route path="registry" element={<Registry />} />
          <Route path="documents" element={<Documents />} />
          <Route path="documents/:identifier" element={<Document />} />
          <Route path="gazette" element={<Gazette />} />
          <Route path="entries" element={<Entries />} />
          <Route path="texts" element={<Texts />} />
          <Route path="akns" element={<Akns />} />
          <Route path="rules" element={<Rules />} />
          <Route path="pipeline" element={<Pipeline />} />
          <Route path="steering" element={<Steering />} />
          <Route path="bench" element={<Bench />} />
          <Route path="notebooks" element={<Notebooks />} />
          <Route path="ontology" element={<Ontology />} />
          <Route path="texts/:language/:number/:position" element={<Text />} />
          <Route path="flags" element={<Flags />} />
          <Route path="research" element={<ResearchProjects />} />
          <Route path="regulatory" element={<Regulatory />} />
          {/* An issue is identified by its edition and number: some exist in one edition only. */}
          <Route path="gazette/:language/:number" element={<Issue />} />
          <Route path="gazette/:number" element={<ArabicIssue />} />
        </Route>
      </Route>
      {/* Paths from before the backoffice moved under /backoffice. */}
      <Route path="/documents" element={<Moved />} />
      <Route path="/documents/:identifier" element={<Moved />} />
      <Route path="/gazette" element={<Moved />} />
      <Route path="/gazette/:language/:number" element={<Moved />} />
      <Route path="/gazette/:number" element={<Moved />} />
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}

// Old path to its /backoffice equivalent, query string kept.
function Moved() {
  const { pathname, search, hash } = useLocation();
  return <Navigate replace to={`/backoffice${pathname}${search}${hash}`} />;
}

// Links from before issues were routed per edition (/gazette/7559) open the Arabic edition.
function ArabicIssue() {
  const { number = "" } = useParams();
  const { search } = useLocation();
  return <Navigate replace to={`/backoffice/gazette/ar/${encodeURIComponent(number)}${search}`} />;
}

const client = new QueryClient();

// Stable references: the provider re-initialises keycloak when they change.
const identity = {
  client: {
    url: import.meta.env.VITE_IDENTITY_URL,
    realm: import.meta.env.VITE_IDENTITY_REALM,
    clientId: import.meta.env.VITE_IDENTITY_CLIENT_ID,
  },
  init: {
    // Looks for an existing session without forcing a sign-in; /backoffice asks for one (Guard).
    onLoad: "check-sso" as const,
    silentCheckSsoRedirectUri: `${window.location.origin}/silent-check-sso.html`,
    checkLoginIframe: false,
  },
};

createRoot(document.getElementById("application")!).render(
  <AuthenticationProvider configuration={identity}>
    <BrowserRouter>
      <QueryClientProvider client={client}>
        <ThemeProvider>
          <Identify />
          <Application />
        </ThemeProvider>
      </QueryClientProvider>
    </BrowserRouter>
  </AuthenticationProvider>
);
