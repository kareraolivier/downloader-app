import { useEffect } from "react";
import { useLocation, useNavigate } from "react-router-dom";

import { useUiStore } from "@/stores/useUiStore";

const ROUTE_BY_DIGIT: Record<string, string> = {
  "1": "/",
  "2": "/downloads",
  "3": "/history",
  "4": "/settings",
  "5": "/about",
};

function isTextEntry(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.tagName === "INPUT" ||
    target.tagName === "TEXTAREA" ||
    target.isContentEditable ||
    target.getAttribute("role") === "textbox"
  );
}

/**
 * Global shortcuts, registered once by the app layout.
 *
 * `Cmd/Ctrl+V` outside a text field jumps to Home and focuses the URL input, so
 * the native paste then lands where the user expects.
 */
export function useKeyboardShortcuts(): void {
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const meta = event.metaKey || event.ctrlKey;
      if (!meta) return;

      const key = event.key.toLowerCase();
      const ui = useUiStore.getState();

      if (key === "v" && !isTextEntry(event.target)) {
        if (location.pathname !== "/") navigate("/");
        ui.requestUrlFocus();
        return;
      }

      if (key === "enter") {
        event.preventDefault();
        if (location.pathname !== "/") navigate("/");
        ui.requestAnalyze();
        return;
      }

      if (key === "b") {
        event.preventDefault();
        ui.toggleSidebar();
        return;
      }

      if (key === "l" && !isTextEntry(event.target)) {
        event.preventDefault();
        if (location.pathname !== "/") navigate("/");
        ui.requestUrlFocus();
        return;
      }

      const route = ROUTE_BY_DIGIT[event.key];
      if (route) {
        event.preventDefault();
        navigate(route);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [navigate, location.pathname]);
}
