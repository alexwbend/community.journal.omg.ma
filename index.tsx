import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AuthenticationProvider } from "integration.identity.mathematikoi.co";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Routes, Route } from "react-router";

import ThemeProvider from "./services/theme";

function Application() {
  return (
    <Routes>
      <Route path="/" element={<></>} />
    </Routes>
  );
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
