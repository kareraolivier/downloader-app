import { Navigate, Route, Routes } from "react-router-dom";
import { Toaster } from "sonner";

import { ErrorBoundary } from "@/components/ErrorBoundary";
import { useDownloadEvents } from "@/hooks/useDownloadEvents";
import { useTheme } from "@/hooks/useTheme";
import { AppLayout } from "@/layouts/AppLayout";
import { AboutPage } from "@/pages/AboutPage";
import { DownloadsPage } from "@/pages/DownloadsPage";
import { HistoryPage } from "@/pages/HistoryPage";
import { HomePage } from "@/pages/HomePage";
import { SettingsPage } from "@/pages/SettingsPage";

export function App() {
  // Both are intentionally root-level: one global event subscription, one theme
  // application per window.
  useDownloadEvents();
  const { resolved } = useTheme();

  return (
    <ErrorBoundary>
      <Routes>
        <Route element={<AppLayout />}>
          <Route path="/" element={<HomePage />} />
          <Route path="/downloads" element={<DownloadsPage />} />
          <Route path="/history" element={<HistoryPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="/about" element={<AboutPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>

      {/* Toasts follow the resolved theme rather than the OS, so an explicit
          light or dark choice is respected here too. */}
      <Toaster
        theme={resolved}
        position="bottom-right"
        closeButton
        richColors
        toastOptions={{
          classNames: {
            toast: "glass-strong !rounded-xl !font-sans",
            title: "!font-medium",
            description: "!text-muted-foreground",
          },
        }}
      />
    </ErrorBoundary>
  );
}

export default App;
