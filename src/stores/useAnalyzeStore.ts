import { create } from "zustand";
import { persist } from "zustand/middleware";

import { analyzeUrl } from "@/commands/video";
import { toErrorMessage } from "@/services/tauri";
import type { DownloadOptions, VideoInfo } from "@/types";
import { DEFAULT_DOWNLOAD_OPTIONS } from "@/types";
import { MAX_RECENT_URLS, STORAGE_KEYS } from "@/utils/constants";
import { hostnameOf, isValidUrl, normalizeUrl, siteLabel } from "@/utils/url";

export interface RecentUrl {
  url: string;
  title: string | null;
  thumbnail: string | null;
  site: string;
  /** RFC 3339 timestamp of the last analysis. */
  at: string;
}

export interface Favorite {
  /** Uploader URL for creators, hostname for sites. */
  id: string;
  label: string;
  kind: "creator" | "site";
  /** A link that opens the creator page or site in the browser. */
  url: string;
}

interface AnalyzeState {
  url: string;
  batchMode: boolean;
  batchText: string;
  info: VideoInfo | null;
  analyzing: boolean;
  error: string | null;
  options: DownloadOptions;
  recentUrls: RecentUrl[];
  favorites: Favorite[];

  setUrl: (url: string) => void;
  setBatchMode: (batchMode: boolean) => void;
  setBatchText: (batchText: string) => void;
  setOptions: (patch: Partial<DownloadOptions>) => void;
  resetOptions: () => void;
  /** Analyzes `url` (or the current input) and stores the result. */
  analyze: (url?: string) => Promise<VideoInfo | null>;
  clearResult: () => void;

  removeRecent: (url: string) => void;
  clearRecents: () => void;
  toggleFavorite: (favorite: Favorite) => void;
  removeFavorite: (id: string) => void;
}

function favoritesFor(info: VideoInfo): Favorite[] {
  const favorites: Favorite[] = [];
  const host = hostnameOf(info.webpage_url);
  if (host) {
    favorites.push({
      id: host,
      label: siteLabel(info.webpage_url),
      kind: "site",
      url: `https://${host}`,
    });
  }
  if (info.uploader && info.uploader_url) {
    favorites.push({
      id: info.uploader_url,
      label: info.uploader,
      kind: "creator",
      url: info.uploader_url,
    });
  }
  return favorites;
}

export const useAnalyzeStore = create<AnalyzeState>()(
  persist(
    (set, get) => ({
      url: "",
      batchMode: false,
      batchText: "",
      info: null,
      analyzing: false,
      error: null,
      options: { ...DEFAULT_DOWNLOAD_OPTIONS },
      recentUrls: [],
      favorites: [],

      setUrl: (url) => set({ url, error: null }),
      setBatchMode: (batchMode) => set({ batchMode }),
      setBatchText: (batchText) => set({ batchText }),

      setOptions: (patch) => set((state) => ({ options: { ...state.options, ...patch } })),
      resetOptions: () => set({ options: { ...DEFAULT_DOWNLOAD_OPTIONS } }),

      analyze: async (candidate) => {
        const target = (candidate ?? get().url).trim();
        if (!isValidUrl(target)) {
          set({ error: "Enter a valid http(s) link to analyze." });
          return null;
        }

        set({ analyzing: true, error: null, url: target });
        try {
          const info = await analyzeUrl(target);
          const entry: RecentUrl = {
            url: normalizeUrl(target),
            title: info.title,
            thumbnail: info.thumbnail,
            site: siteLabel(target),
            at: new Date().toISOString(),
          };
          set((state) => ({
            info,
            analyzing: false,
            // A playlist URL implies the user wants the whole list far more often
            // than just its first entry.
            options: {
              ...state.options,
              playlist: state.options.playlist || info.playlist_count !== null,
            },
            recentUrls: [entry, ...state.recentUrls.filter((item) => item.url !== entry.url)].slice(
              0,
              MAX_RECENT_URLS,
            ),
          }));
          return info;
        } catch (error) {
          set({ analyzing: false, error: toErrorMessage(error), info: null });
          return null;
        }
      },

      clearResult: () => set({ info: null, error: null, url: "" }),

      removeRecent: (url) =>
        set((state) => ({
          recentUrls: state.recentUrls.filter((item) => item.url !== normalizeUrl(url)),
        })),
      clearRecents: () => set({ recentUrls: [] }),

      toggleFavorite: (favorite) =>
        set((state) => {
          const exists = state.favorites.some((item) => item.id === favorite.id);
          return {
            favorites: exists
              ? state.favorites.filter((item) => item.id !== favorite.id)
              : [...state.favorites, favorite],
          };
        }),
      removeFavorite: (id) =>
        set((state) => ({ favorites: state.favorites.filter((item) => item.id !== id) })),
    }),
    {
      name: STORAGE_KEYS.analyze,
      version: 1,
      // Transient analysis results are intentionally not persisted; only the
      // user's preferences and their history of inputs survive a restart.
      partialize: (state) => ({
        options: state.options,
        recentUrls: state.recentUrls,
        favorites: state.favorites,
        batchMode: state.batchMode,
      }),
      merge: (persisted, current) => {
        const stored = (persisted ?? {}) as Partial<AnalyzeState>;
        return {
          ...current,
          ...stored,
          // Guarantees new option fields exist even for older stored payloads.
          options: { ...DEFAULT_DOWNLOAD_OPTIONS, ...(stored.options ?? {}) },
          recentUrls: stored.recentUrls ?? [],
          favorites: stored.favorites ?? [],
        };
      },
    },
  ),
);

/** The favorite candidates (site and creator) for an analyzed video. */
export function favoriteCandidates(info: VideoInfo): Favorite[] {
  return favoritesFor(info);
}
