import { motion } from "framer-motion";
import {
  ChevronsLeft,
  Download,
  History,
  Home,
  Info,
  Monitor,
  Moon,
  PanelLeft,
  Settings,
  Sun,
  Vault,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { NavLink } from "react-router-dom";

import { Button } from "@/components/ui/button";
import { SimpleTooltip } from "@/components/ui/tooltip";
import { selectActiveCount, useDownloadStore } from "@/stores/useDownloadStore";
import { selectTheme, useSettingsStore } from "@/stores/useSettingsStore";
import { useUiStore } from "@/stores/useUiStore";
import type { Theme } from "@/types";
import { cn } from "@/utils/cn";
import { APP_NAME } from "@/utils/constants";
import { THEME_LABELS } from "@/utils/labels";

const THEME_ICONS: Record<Theme, LucideIcon> = {
  system: Monitor,
  light: Sun,
  dark: Moon,
};

/** Cycles system → light → dark so one button covers all three choices. */
function nextTheme(theme: Theme): Theme {
  if (theme === "system") return "light";
  if (theme === "light") return "dark";
  return "system";
}

interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  shortcut: string;
}

const NAV_ITEMS: NavItem[] = [
  { to: "/", label: "Home", icon: Home, shortcut: "1" },
  { to: "/downloads", label: "Downloads", icon: Download, shortcut: "2" },
  { to: "/history", label: "History", icon: History, shortcut: "3" },
  { to: "/settings", label: "Settings", icon: Settings, shortcut: "4" },
  { to: "/about", label: "About", icon: Info, shortcut: "5" },
];

export function Sidebar() {
  const collapsed = useUiStore((state) => state.sidebarCollapsed);
  const toggle = useUiStore((state) => state.toggleSidebar);
  const activeCount = useDownloadStore(selectActiveCount);
  const theme = useSettingsStore(selectTheme);
  const setTheme = useSettingsStore((state) => state.setTheme);
  const ThemeIcon = THEME_ICONS[theme];

  return (
    <motion.aside
      animate={{ width: collapsed ? 76 : 248 }}
      transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
      className="glass relative z-20 flex h-full shrink-0 flex-col border-r border-border/60 bg-surface/30"
    >
      <div className="drag-region flex items-center gap-3 px-4 pb-4 pt-5">
        <NavLink
          to="/"
          className="no-drag flex min-w-0 items-center gap-3 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
          aria-label={APP_NAME}
        >
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-primary to-accent text-primary-foreground shadow-glow">
            <Vault className="size-5" />
          </span>
          {!collapsed && (
            <span className="min-w-0">
              <span className="block truncate font-display text-lg font-semibold leading-tight tracking-tight text-foreground">
                {APP_NAME}
              </span>
              <span className="block truncate text-[11px] uppercase tracking-[0.16em] text-muted-foreground">
                Media downloader
              </span>
            </span>
          )}
        </NavLink>
      </div>

      <nav className="flex-1 space-y-1 px-3" aria-label="Primary">
        {NAV_ITEMS.map((item) => {
          const badge = item.to === "/downloads" && activeCount > 0 ? activeCount : null;
          const link = (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === "/"}
              className={({ isActive }) =>
                cn(
                  "group relative flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                  collapsed && "justify-center px-0",
                  isActive
                    ? "bg-primary/15 text-foreground"
                    : "text-muted-foreground hover:bg-foreground/5 hover:text-foreground",
                )
              }
            >
              {({ isActive }) => (
                <>
                  {isActive && (
                    <motion.span
                      layoutId="sidebar-active-indicator"
                      className="absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-full bg-accent"
                      transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                    />
                  )}
                  <item.icon className="size-[18px] shrink-0" />
                  {!collapsed && <span className="flex-1 truncate">{item.label}</span>}
                  {badge !== null && (
                    <span
                      className={cn(
                        "flex min-w-5 items-center justify-center rounded-full bg-accent px-1.5 text-[10px] font-semibold text-accent-foreground",
                        collapsed && "absolute right-2 top-1 min-w-4 px-1",
                      )}
                    >
                      {badge}
                    </span>
                  )}
                  {!collapsed && (
                    <kbd className="hidden font-mono text-[10px] text-muted-foreground/70 group-hover:inline">
                      ⌘{item.shortcut}
                    </kbd>
                  )}
                </>
              )}
            </NavLink>
          );

          return collapsed ? (
            <SimpleTooltip key={item.to} label={item.label} side="right">
              {link}
            </SimpleTooltip>
          ) : (
            link
          );
        })}
      </nav>

      <div className={cn("flex gap-1 p-3", collapsed && "flex-col items-center")}>
        <SimpleTooltip label={`Theme: ${THEME_LABELS[theme]}`} side="right">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => void setTheme(nextTheme(theme))}
            className="shrink-0 text-muted-foreground"
            aria-label={`Theme: ${THEME_LABELS[theme]}. Switch to ${THEME_LABELS[nextTheme(theme)]}`}
          >
            <ThemeIcon className="size-4" />
          </Button>
        </SimpleTooltip>
        <Button
          variant="ghost"
          size={collapsed ? "icon" : "sm"}
          onClick={toggle}
          className={cn("text-muted-foreground", collapsed ? "w-10 shrink-0" : "flex-1")}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
        >
          {collapsed ? <PanelLeft /> : <ChevronsLeft />}
          {!collapsed && <span className="flex-1 text-left">Collapse</span>}
        </Button>
      </div>
    </motion.aside>
  );
}
