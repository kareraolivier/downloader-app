import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import { HashRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";

import { App } from "./App";
import { TooltipProvider } from "./components/ui/tooltip";

function renderApp() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <HashRouter>
        <TooltipProvider>
          <App />
        </TooltipProvider>
      </HashRouter>
    </QueryClientProvider>,
  );
}

/**
 * Mounts the real app without a Tauri bridge, which is exactly how it behaves in a
 * browser preview: every command rejects with `TauriUnavailableError` and the UI has
 * to stay usable.
 */
describe("App", () => {
  it("renders the home page inside the app shell", async () => {
    renderApp();

    // The layout loads settings on mount; awaiting the first query settles that
    // state update before anything is asserted.
    const nav = await screen.findByRole("navigation", { name: /primary/i });
    for (const label of ["Home", "Downloads", "History", "Settings", "About"]) {
      expect(within(nav).getByRole("link", { name: new RegExp(label) })).toBeInTheDocument();
    }

    expect(screen.getByLabelText("Video URL")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Analyze" })).toBeInTheDocument();
  });

  it("applies a theme class to the document", async () => {
    renderApp();
    await screen.findByLabelText("Video URL");
    const root = document.documentElement;
    expect(root.classList.contains("dark") || root.classList.contains("light")).toBe(true);
  });
});
