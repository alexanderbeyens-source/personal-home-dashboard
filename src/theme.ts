// Appearance: light/dark (or follow the system) with three palettes per mode.
// The choice lives in localStorage only; public/theme-init.js applies it before first paint.

export type ThemeMode = "dark" | "light" | "system";
export type DarkPalette = "gloed" | "gletsjer" | "orchidee";
export type LightPalette = "zand" | "porselein" | "bloesem";

export interface ThemeSettings {
  mode: ThemeMode;
  dark: DarkPalette;
  light: LightPalette;
}

export const THEME_KEY = "northstar.theme";

export const DARK_PALETTES: { id: DarkPalette; label: string; swatch: [string, string] }[] = [
  { id: "gloed", label: "Gloed", swatch: ["#171b23", "#ff6a1a"] },
  { id: "gletsjer", label: "Gletsjer", swatch: ["#121a23", "#4cc3ff"] },
  { id: "orchidee", label: "Orchidee", swatch: ["#1a1524", "#b993ff"] },
];

export const LIGHT_PALETTES: { id: LightPalette; label: string; swatch: [string, string] }[] = [
  { id: "zand", label: "Zand", swatch: ["#fbf8f3", "#c2410c"] },
  { id: "porselein", label: "Porselein", swatch: ["#f8fafc", "#1d5fd1"] },
  { id: "bloesem", label: "Bloesem", swatch: ["#fdf8fa", "#be185d"] },
];

export const DEFAULT_THEME: ThemeSettings = { mode: "dark", dark: "gloed", light: "zand" };

const MODES: ThemeMode[] = ["dark", "light", "system"];

export function readTheme(): ThemeSettings {
  try {
    const raw = JSON.parse(window.localStorage.getItem(THEME_KEY) ?? "null") as Partial<ThemeSettings> | null;
    if (!raw || typeof raw !== "object") return DEFAULT_THEME;
    return {
      mode: MODES.includes(raw.mode as ThemeMode) ? (raw.mode as ThemeMode) : DEFAULT_THEME.mode,
      dark: DARK_PALETTES.some((p) => p.id === raw.dark) ? (raw.dark as DarkPalette) : DEFAULT_THEME.dark,
      light: LIGHT_PALETTES.some((p) => p.id === raw.light) ? (raw.light as LightPalette) : DEFAULT_THEME.light,
    };
  } catch {
    return DEFAULT_THEME;
  }
}

export function systemPrefersLight() {
  return typeof window.matchMedia === "function" && window.matchMedia("(prefers-color-scheme: light)").matches;
}

export function resolvedMode(settings: ThemeSettings): "dark" | "light" {
  if (settings.mode === "system") return systemPrefersLight() ? "light" : "dark";
  return settings.mode;
}

export function applyTheme(settings: ThemeSettings) {
  const mode = resolvedMode(settings);
  const root = document.documentElement;
  root.dataset.theme = mode === "dark" ? settings.dark : settings.light;
  root.dataset.mode = mode;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    // Match the browser chrome to the page background of the active palette.
    meta.setAttribute("content", getComputedStyle(root).getPropertyValue("--bg").trim() || "#0b0d12");
  }
}

export function saveTheme(settings: ThemeSettings) {
  try {
    window.localStorage.setItem(THEME_KEY, JSON.stringify(settings));
  } catch {
    // Private browsing: the choice still applies for this visit.
  }
  applyTheme(settings);
}
