import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AuthenticationProvider } from "integration.identity.mathematikoi.co";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Navigate, Routes, Route, useParams } from "react-router";
import "./index.css";

import ThemeProvider from "./services/theme";
import Layout from "./features/layout";
import Documents from "./features/documents";
import Document from "./features/documents/document";
import Gazette from "./features/gazette";
import Issue from "./features/gazette/issue";

function Application() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route path="/" element={<></>} />
        <Route path="/documents" element={<Documents />} />
        <Route path="/documents/:identifier" element={<Document />} />
        <Route path="/gazette" element={<Gazette />} />
        {/* An issue is identified by its edition and number: some exist in one edition only. */}
        <Route path="/gazette/:language/:number" element={<Issue />} />
        <Route path="/gazette/:number" element={<ArabicIssue />} />
      </Route>
    </Routes>
  );
}

// Links from before issues were routed per edition (/gazette/7559) open the Arabic edition.
function ArabicIssue() {
  const { number = "" } = useParams();
  return <Navigate replace to={`/gazette/ar/${encodeURIComponent(number)}`} />;
}

const client = new QueryClient();

createRoot(document.getElementById("application")!).render(
  <AuthenticationProvider
    configuration={{
      client: {
        url: import.meta.env.VITE_IDENTITY_URL,
        realm: import.meta.env.VITE_IDENTITY_REALM,
        clientId: import.meta.env.VITE_IDENTITY_CLIENT_ID,
      },
      init: {
        onLoad: "login-required",
        checkLoginIframe: false,
      },
    }}
  >
    <BrowserRouter>
      <QueryClientProvider client={client}>
        <ThemeProvider>
          <Application />
        </ThemeProvider>
      </QueryClientProvider>
    </BrowserRouter>
  </AuthenticationProvider>
);
