import { useEffect, useId, useState } from "react";
import { Icon, type IconName } from "./Icon";
import {
  DARK_PALETTES,
  LIGHT_PALETTES,
  applyTheme,
  readTheme,
  resolvedMode,
  saveTheme,
  type ThemeMode,
  type ThemeSettings,
} from "../theme";

const MODE_OPTIONS: { id: ThemeMode; label: string; icon: IconName }[] = [
  { id: "light", label: "Licht", icon: "sun" },
  { id: "dark", label: "Donker", icon: "moon" },
  { id: "system", label: "Systeem", icon: "monitor" },
];

// Appearance control: mode (light / dark / follow the system) plus three palettes for the
// mode that is currently showing. Changes apply immediately and are remembered per browser.
export function ThemePicker() {
  const id = useId();
  const [settings, setSettings] = useState<ThemeSettings>(readTheme);
  const [, setSystemTick] = useState(0);
  const mode = resolvedMode(settings);
  const palettes = mode === "dark" ? DARK_PALETTES : LIGHT_PALETTES;
  const activePalette = mode === "dark" ? settings.dark : settings.light;

  useEffect(() => {
    applyTheme(settings);
    if (settings.mode !== "system" || typeof window.matchMedia !== "function") return;
    const query = window.matchMedia("(prefers-color-scheme: light)");
    const onChange = () => {
      applyTheme(settings);
      setSystemTick((tick) => tick + 1);
    };
    query.addEventListener?.("change", onChange);
    return () => query.removeEventListener?.("change", onChange);
  }, [settings]);

  const update = (next: ThemeSettings) => {
    setSettings(next);
    saveTheme(next);
  };

  return (
    <div className="theme-picker">
      <p className="theme-picker-title" id={`${id}-mode`}>Weergave</p>
      <div className="theme-modes" role="radiogroup" aria-labelledby={`${id}-mode`}>
        {MODE_OPTIONS.map((option) => (
          <button
            key={option.id}
            type="button"
            role="radio"
            aria-checked={settings.mode === option.id}
            className={settings.mode === option.id ? "is-active" : ""}
            onClick={() => update({ ...settings, mode: option.id })}
          >
            <Icon name={option.icon} size={15} />
            <span>{option.label}</span>
          </button>
        ))}
      </div>
      <div className="theme-palettes" role="radiogroup" aria-label={`Kleurenschema ${mode === "dark" ? "donker" : "licht"}`}>
        {palettes.map((palette) => (
          <button
            key={palette.id}
            type="button"
            role="radio"
            aria-checked={activePalette === palette.id}
            className={`theme-swatch${activePalette === palette.id ? " is-active" : ""}`}
            title={palette.label}
            onClick={() => update(mode === "dark"
              ? { ...settings, dark: palette.id as ThemeSettings["dark"] }
              : { ...settings, light: palette.id as ThemeSettings["light"] })}
          >
            <span className="theme-swatch-chip" aria-hidden="true" style={{ background: palette.swatch[0] }}>
              <span style={{ background: palette.swatch[1] }} />
            </span>
            <span className="theme-swatch-label">{palette.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
