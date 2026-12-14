import { useEffect } from "react";
import { Outlet, useLocation } from "react-router-dom";

import { ClipboardPrompt } from "@/components/ClipboardPrompt";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { Sidebar } from "@/components/layout/Sidebar";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useAppUpdater } from "@/hooks/useAppUpdater";
import { useClipboardDetection } from "@/hooks/useClipboardDetection";
import { useKeyboardShortcuts } from "@/hooks/useKeyboardShortcuts";
import { useSettingsStore } from "@/stores/useSettingsStore";

/**
 * Application chrome: sidebar, scrollable content column and the global
 * clipboard prompt. Hooks that must exist exactly once live here.
 */
export function AppLayout() {
  const location = useLocation();
  const loadSettings = useSettingsStore((state) => state.load);
  const loaded = useSettingsStore((state) => state.loaded);

  useKeyboardShortcuts();
  useClipboardDetection(loaded);
  useAppUpdater();

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  return (
    <div className="app-gradient flex h-screen w-screen overflow-hidden text-foreground">
      <Sidebar />

      <main className="relative flex min-w-0 flex-1 flex-col">
        {/* Draggable strip so the frameless-feeling window can still be moved. */}
        <div className="drag-region pointer-events-none absolute inset-x-0 top-0 h-8" />

        <ScrollArea className="h-full" viewportClassName="px-6 py-7 sm:px-8 lg:px-10">
          <div className="mx-auto w-full max-w-5xl pb-16">
            {/* Keyed by route so a crash in one page does not stick around. */}
            <ErrorBoundary key={location.pathname}>
              <Outlet />
            </ErrorBoundary>
          </div>
        </ScrollArea>
      </main>

      <ClipboardPrompt />
    </div>
  );
}
