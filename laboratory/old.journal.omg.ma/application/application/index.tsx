import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Route, Routes } from "react-router";
import Layout from "./features/layout";
import Sources from "./features/source";
import Source from "./features/source/Source";
import ThemeProvider from "./services/Theme";
import Fingerprint from "./features/fingerprint";
import Fingerprints from "./features/fingerprint/Fingerprints";
import Clusters from "./features/fingerprint/Clusters";
import Artifact from "./features/artifact/Artifact";

const queryClient = new QueryClient();

const root = createRoot(document.getElementById("application")!);
root.render(
  <QueryClientProvider client={queryClient}>
    <ThemeProvider>
      <BrowserRouter>
        <Routes>
          <Route element={<Layout />}>
            <Route path="/" element={<Sources />} />
            <Route path="/source/:number/*" element={<Source />} />
            <Route path="/artifact/:identifier/*" element={<Artifact />} />
            <Route path="/fingerprints" element={<Fingerprints />} />
            <Route path="/fingerprints/clusters" element={<Clusters />} />
            <Route path="/fingerprint/:identifer/*" element={<Fingerprint />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </ThemeProvider>
  </QueryClientProvider>
);
