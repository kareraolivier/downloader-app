import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { HashRouter } from "react-router-dom";

import { App } from "./App";
import { TooltipProvider } from "./components/ui/tooltip";
import "./index.css";

/**
 * Long-lived cache with retries disabled: every query here is a local IPC call, so
 * a failure is a real error rather than a flaky network hop worth repeating.
 */
const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: false,
      refetchOnWindowFocus: false,
      staleTime: 10_000,
    },
  },
});

const container = document.getElementById("root");
if (!container) {
  throw new Error("Root container #root is missing from index.html");
}

createRoot(container).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      {/* HashRouter: a Tauri window loads from a file/asset origin where the
          History API has no server to fall back on for deep links. */}
      <HashRouter>
        <TooltipProvider delayDuration={300} skipDelayDuration={200}>
          <App />
        </TooltipProvider>
      </HashRouter>
    </QueryClientProvider>
  </StrictMode>,
);
