import { reactive, watch } from "vue";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { setAppLanguage, setExitOnClose, setIconStyle } from "@/commands";
import { isMac } from "@/utils/platform";

export type ThemeMode = "dark" | "light";
export type ThemeChoice = "dark" | "light" | "system";
export type AccentName =
  | "system"
  | "vscode"
  | "idea"
  | "xcode"
  | "jetbrains"
  | "cursor";
export type RadiusName = "none" | "small" | "large";
export type IconStyle = "default" | "black";

export interface ContextMenuVisibility {
  rename: boolean;
  pin: boolean;
  reveal: boolean;
  close: boolean;
  closeOthers: boolean;
  closeAll: boolean;
}

export interface ToolbarVisibility {
  sidebar: boolean;
  /** 标题栏「文件」菜单入口 */
  fileMenu: boolean;
  /** 标题栏「编辑」菜单入口 */
  editMenu: boolean;
  viewMenu: boolean;
  newFile: boolean;
  openFile: boolean;
  openFolder: boolean;
  save: boolean;
  saveAs: boolean;
  saveAll: boolean;
  format: boolean;
  shortcutHint: boolean;
  statusBar: boolean;
  themeToggle: boolean;
  updateButton: boolean;
  github: boolean;
  gitee: boolean;
  moreMenu: boolean;
  /** 更多菜单中的「工具箱」入口 */
  tools: boolean;
  systemSettings: boolean;
}

export interface Settings {
  theme: ThemeMode; // 实际生效的主题
  themeChoice: ThemeChoice; // 用户在设置里的选择
  fontSize: number;
  wordWrap: boolean;
  indentGuides: boolean;
  sidebarVisible: boolean;
  /** 侧边栏宽度（px），可由分隔条拖拽调整 */
  sidebarWidth: number;
  language: string;
  accent: AccentName;
  zoom: number;
  fontSmoothing: boolean;
  uiFont: string;
  radius: RadiusName;
  layout: "modern" | "classic";
  tabOverflow: "scroll" | "wrap";
  autoUpdate: boolean;
  updateChannel: "stable" | "preview";
  /** 已忽略的更新版本 tag */
  ignoredVersion: string;
  /** 关闭窗口时退出程序（关闭则只隐藏到 Dock） */
  exitOnClose: boolean;
  /** 图标与 Logo 样式 */
  iconStyle: IconStyle;
  /** 工具栏 / 菜单入口显示项 */
  toolbar: ToolbarVisibility;
  /** 标签页右键菜单显示项 */
  tabMenu: ContextMenuVisibility;
  /** 标题栏 / 菜单栏各入口的显示顺序（key 列表，拖拽排序后持久化） */
  toolbarOrder: string[];
  /** 标签页右键菜单项的显示顺序 */
  tabMenuOrder: string[];
}

const STORAGE_KEY = "noteplus.settings";
/** 已完整实现的语言；旧配置中的其它语言值自动回退到默认语言 */
const SUPPORTED_LANGUAGES = ["en-US", "zh-CN", "zh-TW"];
/** 现存配色主题清单（需在 ACCENTS 初始化前可用，供 normalizeLoaded 校验） */
const ACCENT_NAMES: AccentName[] = ["system", "vscode", "idea", "xcode", "jetbrains", "cursor"];

function normalizeLoaded(s: Settings): Settings {
  if (!SUPPORTED_LANGUAGES.includes(s.language)) s.language = DEFAULT_SETTINGS.language;
  // 已下线的配色主题（旧配置里保存过）回退到系统默认
  if (!ACCENT_NAMES.includes(s.accent)) s.accent = DEFAULT_SETTINGS.accent;
  if (!Number.isFinite(s.sidebarWidth)) s.sidebarWidth = DEFAULT_SETTINGS.sidebarWidth;
  s.sidebarWidth = Math.min(480, Math.max(180, Math.round(s.sidebarWidth)));
  return s;
}

export const DEFAULT_SETTINGS: Settings = {
  theme: "dark",
  themeChoice: "dark",
  fontSize: 14,
  wordWrap: false,
  indentGuides: false,
  sidebarVisible: true,
  sidebarWidth: 240,
  language: "zh-CN",
  accent: "system",
  zoom: 100,
  fontSmoothing: true,
  uiFont: "system",
  radius: "small",
  layout: "modern",
  tabOverflow: "scroll",
  autoUpdate: true,
  updateChannel: "stable",
  ignoredVersion: "",
  exitOnClose: false,
  iconStyle: "default",
  toolbar: {
    sidebar: true,
    fileMenu: true,
    editMenu: true,
    viewMenu: true,
    newFile: true,
    openFile: true,
    openFolder: true,
    save: true,
    saveAll: true,
    format: true,
    saveAs: true,
    shortcutHint: true,
    statusBar: true,
    themeToggle: true,
    updateButton: true,
    github: true,
    gitee: true,
    moreMenu: true,
    tools: true,
    systemSettings: true,
  },
  tabMenu: {
    rename: true,
    pin: true,
    reveal: true,
    close: true,
    closeOthers: true,
    closeAll: true,
  },
  toolbarOrder: [
    "sidebar", "fileMenu", "editMenu", "viewMenu", "newFile", "openFile", "openFolder",
    "save", "saveAs", "saveAll",
    "format", "print", "undo", "redo", "cut", "copy", "paste", "find", "replace",
    "zoomIn", "zoomOut", "wordWrap", "indentGuides", "moreMenu",
    "updateButton", "github", "gitee", "themeToggle", "shortcutHint", "systemSettings",
  ],
  tabMenuOrder: ["rename", "pin", "reveal", "close", "closeOthers", "closeAll"],
};

/** 合并旧配置的顺序数组：保留已知项顺序，新增项插回默认相对位置 */
function mergeOrder(defaults: string[], saved: unknown): string[] {
  if (!Array.isArray(saved)) return [...defaults];
  const result = [...new Set(saved.filter((k): k is string => typeof k === "string" && defaults.includes(k)))];
  for (const key of defaults) {
    if (result.includes(key)) continue;
    const pos = defaults.indexOf(key);
    let insertAt = result.length;
    for (let i = pos - 1; i >= 0; i--) {
      const idx = result.indexOf(defaults[i]);
      if (idx >= 0) {
        insertAt = idx + 1;
        break;
      }
    }
    result.splice(insertAt, 0, key);
  }
  return result;
}

function load(): Settings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const saved = JSON.parse(raw) as Partial<Settings> & { keepInDock?: boolean };
      // 兼容旧版「关闭窗口时驻留 Dock」字段（语义与 exitOnClose 相反）
      if (typeof saved.keepInDock === "boolean") {
        saved.exitOnClose = !saved.keepInDock;
        delete saved.keepInDock;
      }
      const legacyAccents: Record<string, AccentName> = {
        blue: "system",
        indigo: "jetbrains",
        teal: "system",
      };
      if (saved.accent && legacyAccents[saved.accent]) {
        saved.accent = legacyAccents[saved.accent];
      }
      // 旧版「更多菜单」里的项目已迁移：另存为 → 主操作栏，在 Finder 中显示 / 关闭* → 标签页右键菜单
      if (saved.toolbar) {
        const legacy = saved.toolbar as unknown as Record<string, unknown>;
        delete legacy.reveal;
        delete legacy.closeTab;
        delete legacy.closeOthers;
        delete legacy.closeAll;
        // 查找替换按钮已整体移除
        delete legacy.find;
      }
      // 更多入口统一迁移到标题栏（从旧顺序中移除，让 mergeOrder 按新默认位置插入）
      if (Array.isArray(saved.toolbarOrder)) {
        saved.toolbarOrder = saved.toolbarOrder.filter((k) => k !== "moreMenu");
      }
      return normalizeLoaded({
        ...DEFAULT_SETTINGS,
        ...saved,
        toolbar: { ...DEFAULT_SETTINGS.toolbar, ...(saved.toolbar ?? {}) },
        tabMenu: { ...DEFAULT_SETTINGS.tabMenu, ...(saved.tabMenu ?? {}) },
        toolbarOrder: mergeOrder(DEFAULT_SETTINGS.toolbarOrder, saved.toolbarOrder),
        tabMenuOrder: mergeOrder(DEFAULT_SETTINGS.tabMenuOrder, saved.tabMenuOrder),
      });
    }
  } catch {
    /* ignore */
  }
  return normalizeLoaded({
    ...DEFAULT_SETTINGS,
    toolbarOrder: [...DEFAULT_SETTINGS.toolbarOrder],
    tabMenuOrder: [...DEFAULT_SETTINGS.tabMenuOrder],
  });
}

export const settings = reactive<Settings>(load());

// tint / edge 为带 alpha 的强调色，用于标签胶囊等（WKWebView 不支持 color-mix）
interface AccentColors {
  dark: string;
  light: string;
  tintDark: string;
  tintLight: string;
  edgeDark: string;
  edgeLight: string;
}

function accentColors(dark: string, light: string): AccentColors {
  return {
    dark,
    light,
    tintDark: `${dark}40`,
    tintLight: `${light}33`,
    edgeDark: `${dark}66`,
    edgeLight: `${light}5c`,
  };
}

export const ACCENTS: Record<AccentName, AccentColors> = {
  // 系统默认：冷调系统蓝强调色，搭配蓝灰色板（见 THEME_PALETTES.system）
  system: accentColors("#5b9cff", "#2f6fd0"),
  vscode: accentColors("#4fc1ff", "#007acc"),
  idea: accentColors("#9bb7ee", "#4b6eaf"),
  xcode: accentColors("#5ab4ff", "#0a84ff"),
  jetbrains: accentColors("#b3a1ff", "#7b61ff"),
  cursor: accentColors("#9cc8ff", "#4c8fe0"),
};

/** 十六进制颜色混合：把强调色按 amount 比例混入基础色（WKWebView 不支持 color-mix，故手动算） */
function mixHex(base: string, accent: string, amount: number): string {
  const parse = (hex: string): [number, number, number] => {
    const h = hex.replace("#", "");
    const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
    return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16)) as [number, number, number];
  };
  const [r1, g1, b1] = parse(base);
  const [r2, g2, b2] = parse(accent);
  const ch = (a: number, b: number) =>
    Math.round(a + (b - a) * amount).toString(16).padStart(2, "0");
  return `#${ch(r1, r2)}${ch(g1, g2)}${ch(b1, b2)}`;
}

interface SurfacePalette {
  bg: string;
  panel: string;
  panel2: string;
  hover: string;
  border: string;
  gutter: string;
  editor: string;
  text: string;
  muted: string;
  sidebar: string;
  primary: string;
  /** 标签栏底色（缺省用 --chrome） */
  tabbar?: string;
  /** 标签页选中/未选中/悬停底色（缺省沿用强调色淡底 / panel-2 / hover） */
  tabActive?: string;
  tabInactive?: string;
  tabHover?: string;
  /** 悬停时的前景色（缺省用 --text），浅色悬停底上改用深色保证可读 */
  hoverFg?: string;
}

export const THEME_PALETTES: Record<AccentName, { light: SurfacePalette; dark: SurfacePalette }> = {
  // 系统默认：冷调蓝灰。资源管理器/状态栏/标题栏/工具栏共用 bg，编辑器行号列 gutter、
  // 编辑器内容 editor、标签栏 panel2，标签页三态与底部容器单独给值（tabActive/tabInactive/tabHover/panel）
  system: {
    light: {
      bg: "#e5ebf5", panel: "#f5f7fe", panel2: "#f7f9ff", hover: "#c5d9f7", border: "#d9e4f5", gutter: "#dfe6f3", editor: "#f5f9ff", text: "#1d2939", muted: "#64748b", sidebar: "#e5ebf5", primary: "#2f6fd0",
      tabbar: "#f7f9ff", tabActive: "#d9e7ff", tabInactive: "#e4eaf6", tabHover: "#d8dff0", hoverFg: "#2f6fd0",
    },
    dark: {
      bg: "#1c2943", panel: "#232d42", panel2: "#212c42", hover: "#c5d9f7", border: "#2a3c5e", gutter: "#243753", editor: "#313e53", text: "#d9e2f2", muted: "#8fa2c4", sidebar: "#1c2943", primary: "#5b9cff",
      tabbar: "#212c42", tabActive: "#204277", tabInactive: "#293a57", tabHover: "#2f4467", hoverFg: "#2f6fd0",
    },
  },
  vscode: {
    light: { bg: "#dddddd", panel: "#ffffff", panel2: "#f3f3f3", hover: "#e5f1fb", border: "#e0e0e0", gutter: "#e5e5e5", editor: "#ffffff", text: "#333333", muted: "#6a6a6a", sidebar: "#f3f3f3", primary: "#007acc" },
    dark: { bg: "#333333", panel: "#252526", panel2: "#2d2d30", hover: "#264f78", border: "#3c3c3c", gutter: "#1b1b1c", editor: "#1e1e1e", text: "#cccccc", muted: "#858585", sidebar: "#252526", primary: "#007acc" },
  },
  idea: {
    light: { bg: "#e6e7eb", panel: "#ffffff", panel2: "#eff0f2", hover: "#dae7f9", border: "#d5d7db", gutter: "#dee1e7", editor: "#ffffff", text: "#2b2b2b", muted: "#6a6d71", sidebar: "#ebecf0", primary: "#4b6eaf" },
    dark: { bg: "#3c3f41", panel: "#3c3f41", panel2: "#3c3f41", hover: "#484e56", border: "#555657", gutter: "#262626", editor: "#2b2b2b", text: "#bbbbbb", muted: "#8b8d8f", sidebar: "#313335", primary: "#6a87c5" },
  },
  xcode: {
    light: { bg: "#e9edf3", panel: "#ffffff", panel2: "#ebeff5", hover: "#dbecff", border: "#cfd8e4", gutter: "#dde5ef", editor: "#ffffff", text: "#1f2937", muted: "#626e7e", sidebar: "#f2f5fa", primary: "#0a84ff" },
    dark: { bg: "#2d333b", panel: "#252932", panel2: "#2d333b", hover: "#1d4575", border: "#5e6a7c", gutter: "#191d22", editor: "#1f2329", text: "#d7dde7", muted: "#959ead", sidebar: "#252932", primary: "#0a84ff" },
  },
  jetbrains: {
    light: { bg: "#ebedf1", panel: "#ffffff", panel2: "#ebedf1", hover: "#e5e1fb", border: "#d3d8e0", gutter: "#e0e4eb", editor: "#ffffff", text: "#1f2328", muted: "#646c77", sidebar: "#f2f3f5", primary: "#6c5dd3" },
    dark: { bg: "#2b2d30", panel: "#2b2d30", panel2: "#2b2d30", hover: "#3d3a59", border: "#4d5056", gutter: "#18191c", editor: "#1e1f22", text: "#dfe1e5", muted: "#a1a4ab", sidebar: "#2b2d30", primary: "#7b61ff" },
  },
  cursor: {
    light: { bg: "#f2f3f5", panel: "#ffffff", panel2: "#eff1f5", hover: "#deebff", border: "#d5dae2", gutter: "#e4e8ef", editor: "#ffffff", text: "#1f242d", muted: "#656f7e", sidebar: "#f4f5f7", primary: "#3b82f6" },
    dark: { bg: "#1b1e27", panel: "#151821", panel2: "#1b1e27", hover: "#1f3352", border: "#525b6f", gutter: "#0b0d14", editor: "#0f111a", text: "#d5d7de", muted: "#8e95a4", sidebar: "#151821", primary: "#6ba4ff" },
  },
};

/** 把一组设置应用到界面（支持设置弹框的实时预览） */
export function applyVisual(s: Settings) {
  const body = document.body;
  if (!body) return;
  body.classList.toggle("theme-light", s.theme === "light");
  body.classList.toggle("no-font-smoothing", !s.fontSmoothing);
  body.classList.toggle("mono-ui", s.uiFont === "mono");
  body.classList.toggle("layout-modern", s.layout === "modern");
  body.classList.toggle("tab-wrap", s.tabOverflow === "wrap");

  const accent = ACCENTS[s.accent] ?? ACCENTS.system;
  const light = s.theme === "light";
  const accentHex = light ? accent.light : accent.dark;
  // 而不是把高饱和强调色混进固定中性灰——主题色调干净、彼此差异明显
  const p = (THEME_PALETTES[s.accent] ?? THEME_PALETTES.system)[light ? "light" : "dark"];
  // 磨砂玻璃：UI 变量带 alpha，让窗口底层的原生毛玻璃透出来；
  // 编辑器内部使用同色但实色的 --editor-* 变量，视觉保持原样
  const glass = (hex: string, alpha: string) => `${hex}${alpha}`;
  // 而不是深色桌面。用色板里柔和的 primary 主色，避免染成高饱和蓝
  const wash = mixHex(p.panel, p.primary, light ? 0.34 : 0.26);
  const accentVars: Array<[string, string]> = [
    ["--accent", accentHex],
    ["--accent-tint", light ? accent.tintLight : accent.tintDark],
    ["--accent-edge", light ? accent.edgeLight : accent.edgeDark],
    // 文本选中底色跟随主题：深色用更实的强调色，浅色用浅淡的强调色
    ["--selection-bg", light ? `${accent.light}4d` : `${accent.dark}8c`],
    // 当前行高亮必须是低透明度：CodeMirror 选区层绘制在内容层下方，
    // 不透明的行背景会把当前行的选区颜色完全盖住
    ["--active-line", light ? `${accent.light}1f` : `${accent.dark}22`],
    // 整套表面色取自当前配色主题色板，半透明叠出磨砂
    // 浅色主题提高不透明度：深色壁纸上框架层不会被压灰；深色主题维持磨砂强度
    ["--bg", glass(p.bg, light ? "e6" : "b3")],
    ["--panel", glass(p.panel, light ? "f2" : "a6")],
    ["--panel-2", glass(p.panel2, light ? "e8" : "99")],
    ["--hover", glass(p.hover, light ? "d9" : "8c")],
    ["--border", p.border],
    ["--gutter", p.gutter],
    ["--text", p.text],
    ["--muted", p.muted],
    ["--sidebar", p.sidebar],
    // 弹窗/菜单等需要高可读性的表面：接近实色的主题面板色
    // 浅色主题下实色面板完全不透明，作为框架垫底隔绝深色壁纸；深色主题也提高不透明度
    ["--panel-solid", light ? p.panel : `${p.panel}f5`],
    // 弹出层（设置 / 更新 / 命令面板 / 菜单 / 右键菜单等）：接近实色，跨平台不受壁纸影响
    ["--popup-bg", light ? `${p.panel}fb` : `${p.panel}f5`],
    ["--popup-bg-2", light ? `${p.panel2}f7` : `${p.panel2}f5`],
    // 顶栏/标签栏/状态栏用 chrome 色，侧栏用 sidebar 色
    ["--chrome", p.bg],
    ["--sidebar-solid", p.sidebar],
    ["--editor-bg", p.editor],
    ["--editor-bg-2", p.panel2],
    ["--editor-hover", p.hover],
    // 标签栏/标签页专用色：仅部分主题给出精确值，其余置空以回退到通用变量
    ["--tabbar", p.tabbar ?? ""],
    ["--tab-active-bg", p.tabActive ?? ""],
    ["--tab-inactive-bg", p.tabInactive ?? ""],
    ["--tab-hover-bg", p.tabHover ?? ""],
    ["--hover-fg", p.hoverFg ?? ""],
    ["--glass-wash", `radial-gradient(130% 110% at 6% -12%, ${wash}${light ? "66" : "59"} 0%, transparent 62%), radial-gradient(120% 100% at 100% 112%, ${wash}${light ? "40" : "3d"} 0%, transparent 60%)`],
    ["--ui-radius", s.radius === "none" ? "0px" : s.radius === "large" ? "12px" : "6px"],
  ];
  // 同时写到 html 根节点和 body：CodeMirror 等注入到页面中的样式从根节点继承
  const root = document.documentElement;
  for (const [key, value] of accentVars) {
    body.style.setProperty(key, value);
    root.style.setProperty(key, value);
  }
  document.documentElement.style.fontSize = `${(s.zoom / 100) * 16}px`;

  const uiFonts: Record<string, string> = {
    system: "",
    mono: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
  };
  body.style.setProperty("--ui-font-family", uiFonts[s.uiFont] ?? s.uiFont);
}

// 真实系统外观由 Rust 侧提供，WKWebView 的 prefers-color-scheme 在 macOS 上不可靠
let systemIsDark = true;

/** 解析「跟随系统」主题（同步，供设置弹框预览使用） */
export function systemTheme(): ThemeMode {
  return systemIsDark ? "dark" : "light";
}

/** 直接选择主题（设置面板与标题栏主题菜单共用） */
export function chooseTheme(choice: ThemeChoice): void {
  settings.themeChoice = choice;
  settings.theme = choice === "system" ? systemTheme() : choice;
}

/** 顶栏主题按钮：点击按 亮色 → 暗色 → 跟随系统 循环切换 */
export function cycleTheme(): void {
  const order: ThemeChoice[] = ["light", "dark", "system"];
  const next = order[(order.indexOf(settings.themeChoice) + 1) % order.length];
  chooseTheme(next);
}

function onSystemThemeChanged(dark: boolean) {
  systemIsDark = dark;
  if (settings.themeChoice === "system") {
    settings.theme = dark ? "dark" : "light";
  }
}

/** 初始化视觉设置，并监听系统主题变化 */
export function initVisualSettings() {
  applyVisual(settings);
  // 启动时把关窗行为、Dock 图标样式、界面语言同步到 Rust
  setExitOnClose(settings.exitOnClose).catch(() => undefined);
  setIconStyle(settings.iconStyle === "black").catch(() => undefined);
  setAppLanguage(settings.language).catch(() => undefined);
  // Rust 侧只在 macOS 上检测系统外观；Windows 的 WebView2 媒体查询可靠，直接使用
  if (!isMac) {
    watchMediaTheme();
    return;
  }
  // 启动时读取真实系统外观
  invoke<boolean>("get_system_dark")
    .then(onSystemThemeChanged)
    .catch(watchMediaTheme); // 非 Tauri 环境（浏览器调试）用媒体查询兜底
  // 系统外观变化时由 Rust 广播
  listen<boolean>("system:theme-changed", (e) => onSystemThemeChanged(e.payload)).catch(
    () => undefined
  );
}

function watchMediaTheme() {
  const mq = window.matchMedia?.("(prefers-color-scheme: dark)");
  onSystemThemeChanged(mq?.matches ?? true);
  mq?.addEventListener("change", (e) => onSystemThemeChanged(e.matches));
}

watch(settings, (s) => {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
  applyVisual(s);
  setExitOnClose(s.exitOnClose).catch(() => undefined);
  setIconStyle(s.iconStyle === "black").catch(() => undefined);
});

// 语言变化时同步到 Rust：重启后原生菜单 / 系统对话框跟随应用内语言
watch(
  () => settings.language,
  (lang) => {
    setAppLanguage(lang).catch(() => undefined);
  }
);

export function resetSettings() {
  Object.assign(settings, DEFAULT_SETTINGS);
}

/** 一键切换亮色 / 暗色（同时把主题选择固定为对应值，不再跟随系统） */
export function toggleTheme() {
  const next: ThemeMode = settings.theme === "dark" ? "light" : "dark";
  settings.themeChoice = next;
  settings.theme = next;
}

export function zoomIn() {
  settings.fontSize = Math.min(28, settings.fontSize + 1);
}

export function zoomOut() {
  settings.fontSize = Math.max(9, settings.fontSize - 1);
}

export function zoomReset() {
  settings.fontSize = DEFAULT_SETTINGS.fontSize;
}
