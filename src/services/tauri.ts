import { invoke, isTauri } from "@tauri-apps/api/core";
import type { InvokeArgs } from "@tauri-apps/api/core";

/**
 * Raised when a command runs outside a Tauri window (unit tests, `vite dev` in a
 * plain browser, Playwright smoke runs). Callers treat it as "no backend" rather
 * than as a failure worth alarming the user about.
 */
export class TauriUnavailableError extends Error {
  readonly command: string;

  constructor(command: string) {
    super(`The desktop backend is not available (tried to call "${command}").`);
    this.name = "TauriUnavailableError";
    this.command = command;
  }
}

/** A command that reached the backend and came back with an error string. */
export class CommandError extends Error {
  readonly command: string;

  constructor(command: string, message: string) {
    super(message);
    this.name = "CommandError";
    this.command = command;
  }
}

export function isDesktopRuntime(): boolean {
  try {
    return isTauri();
  } catch {
    return false;
  }
}

/**
 * Every Rust command maps its error type to a plain `String`, so a rejection is
 * usually already a readable sentence. Anything else is coerced defensively.
 */
export function toErrorMessage(error: unknown): string {
  if (typeof error === "string") return error;
  if (error instanceof Error) return error.message;
  if (error && typeof error === "object") {
    const maybeMessage = (error as { message?: unknown }).message;
    if (typeof maybeMessage === "string") return maybeMessage;
    try {
      return JSON.stringify(error);
    } catch {
      return "Unknown error";
    }
  }
  return "Unknown error";
}

/**
 * Single entry point for IPC. Guards against a missing bridge and normalizes
 * rejections into `CommandError` so UI code never has to inspect `unknown`.
 */
export async function safeInvoke<T>(command: string, args?: InvokeArgs): Promise<T> {
  if (!isDesktopRuntime()) {
    throw new TauriUnavailableError(command);
  }
  try {
    return await invoke<T>(command, args);
  } catch (error) {
    throw new CommandError(command, toErrorMessage(error));
  }
}

/**
 * Variant for read-only calls that should quietly degrade when the backend is
 * absent, e.g. the initial settings and dependency probes.
 */
export async function invokeOrFallback<T>(
  command: string,
  fallback: T,
  args?: InvokeArgs,
): Promise<T> {
  try {
    return await safeInvoke<T>(command, args);
  } catch (error) {
    if (error instanceof TauriUnavailableError) return fallback;
    throw error;
  }
}
