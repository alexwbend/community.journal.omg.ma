import { theme, type ThemeConfig } from "antd";

export const PALETTE = {
  light: { bg: "#f6f3ec", surface: "#fffdf8", sunken: "#efebe2", ink: "#1b1916", muted: "#5f564c", line: "#d9d2c5",
           accent: "#0b5f78", accentSoft: "#e1eef2", valid: "#25663a", warn: "#855200", fail: "#a7261b" },
  dark:  { bg: "#181614", surface: "#211e1b", sunken: "#13110f", ink: "#ece7dd", muted: "#a69c8e", line: "#3a352f",
           accent: "#6cc3dc", accentSoft: "#1d3239", valid: "#74c58a", warn: "#e0a84a", fail: "#ff8a7a" },
} as const;

export const FONT = {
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
      borderRadius: 4, borderRadiusSM: 3, borderRadiusLG: 6, controlHeight: 32,
      wireframe: false, boxShadow: "none", boxShadowSecondary: "0 4px 16px rgba(0,0,0,.12)",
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
