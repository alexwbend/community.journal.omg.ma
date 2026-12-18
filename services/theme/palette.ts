import { theme, type ThemeConfig } from "antd";

export const PALETTE = {
  light: { bg: "#fbfbf8", surface: "#fdfdfb", sunken: "#f3f3ee", ink: "#111110", muted: "#63635b", line: "#dcdcd3",
           accent: "#006233", accentSoft: "#e6f0ea", valid: "#3f6f12", warn: "#855200", fail: "#a7261b" },
  dark:  { bg: "#131312", surface: "#1a1a19", sunken: "#0e0e0d", ink: "#ecece6", muted: "#a3a39a", line: "#33332f",
           accent: "#4fb883", accentSoft: "#17281f", valid: "#a3cf63", warn: "#e0a84a", fail: "#ff8a7a" },
} as const;

export const FONT = {
  serif: `"Source Serif 4", "Noto Serif", Georgia, serif`,
  ui: `"IBM Plex Sans", "IBM Plex Sans Arabic", system-ui, sans-serif`,
  lawFr: `"Source Serif 4", "Noto Serif", Georgia, serif`,
  lawAr: `"Noto Naskh Arabic", Amiri, "Source Serif 4", serif`,
  mono: `"IBM Plex Mono", ui-monospace, Menlo, monospace`,
};

export function journalTheme(mode: "light" | "dark"): ThemeConfig {
  const p = PALETTE[mode];
  return {
    algorithm: mode === "dark" ? theme.darkAlgorithm : theme.defaultAlgorithm,
    cssVar: { key: "journal" },
    token: {
      colorPrimary: p.accent, colorInfo: p.accent, colorLink: p.accent,
      colorSuccess: p.valid, colorWarning: p.warn, colorError: p.fail,
      colorBgBase: p.bg, colorBgLayout: p.bg, colorBgContainer: p.surface, colorBgElevated: p.surface,
      colorTextBase: p.ink, colorTextSecondary: p.muted, colorBorder: p.line, colorBorderSecondary: p.line,
      fontFamily: FONT.ui, fontFamilyCode: FONT.mono, fontSize: 14, lineHeight: 1.6,
      borderRadius: 6, borderRadiusSM: 4, borderRadiusLG: 8, controlHeight: 32,
      wireframe: false, boxShadow: "none", boxShadowSecondary: mode === "dark" ? "0 4px 16px rgba(0,0,0,.4)" : "none",
    },
    components: {
      Table: { headerBg: p.sunken, headerColor: p.muted, rowHoverBg: p.sunken, cellPaddingBlockSM: 6, fontSize: 13 },
      Card: { headerBg: "transparent" },
      Tag: { defaultBg: p.sunken, defaultColor: p.ink },
      Button: { primaryShadow: "none", defaultShadow: "none", fontWeight: 500 },
      Menu: { itemBg: "transparent", activeBarBorderWidth: 0 },
      Timeline: { dotBg: p.bg },
    },
  };
}
