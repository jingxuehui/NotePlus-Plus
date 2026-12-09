<script setup lang="ts">
import { defineAsyncComponent, onMounted, onBeforeUnmount, ref } from "vue";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import FileTree from "./components/FileTree.vue";
import TitleBar from "./components/TitleBar.vue";
import MenuBar from "./components/MenuBar.vue";
import TabBar from "./components/TabBar.vue";
import EditorPane from "./components/EditorPane.vue";
import ImagePreview from "./components/ImagePreview.vue";
import StatusBar from "./components/StatusBar.vue";
import ConfirmModal from "./components/ConfirmModal.vue";
import Welcome from "./components/Welcome.vue";
import Toast from "./components/Toast.vue";
import GlobalTooltip from "./components/GlobalTooltip.vue";

// 弹窗类组件按需加载，减小首屏模块求值与主 chunk 体积
const SettingsPanel = defineAsyncComponent(() => import("./components/SettingsPanel.vue"));
const UpdateCenter = defineAsyncComponent(() => import("./components/UpdateCenter.vue"));
const ToolsPanel = defineAsyncComponent(() => import("./components/ToolsPanel.vue"));
const CommandPalette = defineAsyncComponent(() => import("./components/CommandPalette.vue"));
import { installGlobalTooltip } from "./stores/tooltip";
import { settings, initVisualSettings } from "./stores/settings";
import { updater } from "./stores/updater";
import { confirmChoice, toggleSettings, togglePalette, cycleMdPreview, ui } from "./stores/ui";
import { registerCommands, type PaletteCommand } from "./stores/commands";
import { t } from "./i18n";
import {
  tabsState,
  activeTab,
  newTab,
  openWithDialog,
  openFolderWithDialog,
  openFiles,
  openPath,
  saveTab,
  saveTabAs,
  saveAll,
  removeTab,
  closeAllTabs,
  closeOtherTabs,
  type Tab,
} from "./stores/tabs";
import { loadRoot, treeState, closeAllRoots } from "./stores/filetree";
import { classifyDroppedPaths } from "./commands";
import { notify } from "./stores/toast";
import { initSessionAutosave, restoreSession } from "./stores/session";
import { zoomIn, zoomOut, zoomReset } from "./stores/settings";
import {
  openFindWindow,
  openReplaceWindow,
  initFindBridge,
  findNextMatch,
  findPrevMatch,
} from "./find/bridge";
import {
  editorUndo,
  editorRedo,
  editorCut,
  editorCopy,
  editorPaste,
  editorToggleComment,
} from "./editor/actions";
import { printDocument } from "./editor/print";
import { formatDocument } from "./editor/format";
import { SHORTCUTS } from "./data/shortcuts";
import { isMac, isWindows } from "./utils/platform";

// ---------- 启动画面：HTML 首屏 splash 由 main.ts 管理，会话恢复完成后淡出 ----------
let restoreFallback: number | undefined;

// ---------- 侧边栏拖拽调宽 ----------
let sidebarResizing = false;
let sidebarResizeStartX = 0;
let sidebarResizeStartWidth = 0;
let sidebarResizeFrame: number | undefined;

function startSidebarResize(e: MouseEvent) {
  sidebarResizing = true;
  sidebarResizeStartX = e.clientX;
  sidebarResizeStartWidth = settings.sidebarWidth;
  document.body.style.cursor = "col-resize";
  document.body.style.userSelect = "none";
  document.addEventListener("mousemove", onSidebarResize);
  document.addEventListener("mouseup", stopSidebarResize);
}

function onSidebarResize(e: MouseEvent) {
  if (!sidebarResizing) return;
  const width = sidebarResizeStartWidth + (e.clientX - sidebarResizeStartX);
  if (sidebarResizeFrame !== undefined) cancelAnimationFrame(sidebarResizeFrame);
  sidebarResizeFrame = requestAnimationFrame(() => {
    settings.sidebarWidth = Math.min(480, Math.max(180, Math.round(width)));
  });
}

function stopSidebarResize() {
  if (!sidebarResizing) return;
  sidebarResizing = false;
  document.body.style.cursor = "";
  document.body.style.userSelect = "";
  document.removeEventListener("mousemove", onSidebarResize);
  document.removeEventListener("mouseup", stopSidebarResize);
  if (sidebarResizeFrame !== undefined) cancelAnimationFrame(sidebarResizeFrame);
}

onBeforeUnmount(() => {
  clearTimeout(restoreFallback);
  stopSidebarResize();
});

// 主题 / 配色 / 缩放等由 settings store 统一应用

// ---------- 关闭标签（含未保存确认） ----------
async function requestClose(tabId: number) {
  const tab = tabsState.tabs.find((t) => t.id === tabId);
  if (!tab) return;
  if (!tab.dirty) {
    removeTab(tabId);
    return;
  }
  const choice = await confirmChoice(
    t("confirm.unsavedTitle"),
    t("confirm.unsavedMsg", { name: tab.name }),
    [t("common.save"), t("common.dontSave"), t("common.cancel")]
  );
  if (choice === t("common.save")) {
    const ok = await saveTab(tab);
    if (ok) removeTab(tabId);
  } else if (choice === t("common.dontSave")) {
    removeTab(tabId);
  }
}

/** 批量关闭前确认未保存的更改；返回 false 表示用户取消或保存失败 */
async function confirmDiscard(tabs: Tab[]): Promise<boolean> {
  const dirty = tabs.filter((tab) => tab.dirty);
  if (!dirty.length) return true;
  const choice = await confirmChoice(
    t("confirm.unsavedTitle"),
    dirty.length === 1
      ? t("confirm.unsavedMsg", { name: dirty[0].name })
      : t("confirm.unsavedManyMsg", { count: dirty.length }),
    [t("common.save"), t("common.dontSave"), t("common.cancel")]
  );
  if (choice === t("common.save")) {
    for (const tab of dirty) {
      if (!(await saveTab(tab))) return false;
    }
    return true;
  }
  return choice === t("common.dontSave");
}

async function requestCloseAll() {
  if (await confirmDiscard(tabsState.tabs)) closeAllTabs();
}

async function requestCloseOthers(keepId: number) {
  if (await confirmDiscard(tabsState.tabs.filter((tab) => tab.id !== keepId))) {
    closeOtherTabs(keepId);
  }
}

async function openFolder() {
  const dir = await openFolderWithDialog();
  if (dir) {
    try {
      await loadRoot(dir);
      settings.sidebarVisible = true;
    } catch (e) {
      console.error(e);
    }
  }
}

/** 判断文件路径是否位于文件夹内（统一分隔符，Windows 下忽略大小写） */
function isPathInFolder(path: string | null, folder: string): boolean {
  if (!path) return false;
  const norm = (v: string) => {
    const s = v.replace(/\\/g, "/").replace(/\/+$/, "");
    return isWindows ? s.toLowerCase() : s;
  };
  const root = norm(folder);
  const target = norm(path);
  if (!root) return target.startsWith("/");
  return target === root || target.startsWith(`${root}/`);
}

async function closeFolder() {
  const choice = await confirmChoice(t("confirm.closeFolderTitle"), t("confirm.closeFolderMsg"), [
    t("common.confirm"),
    t("common.cancel"),
  ]);
  if (choice !== t("common.confirm")) return;

  // 关闭所有文件夹：只关闭这些文件夹内的标签，文件夹外打开的文件与未命名新文件保持打开
  const inFolders = tabsState.tabs.filter((tab) =>
    treeState.roots.some((root) => isPathInFolder(tab.path, root))
  );
  if (!(await confirmDiscard(inFolders))) return;
  for (const tab of inFolders) removeTab(tab.id);
  closeAllRoots();
}

// ---------- 命令面板：内容与主页（欢迎页）快捷键列表一致，共用 SHORTCUTS 数据 ----------
/** 主页快捷键 → 对应操作（与 onKeydown 中的按键行为一致） */
const shortcutRun: Record<string, () => void | Promise<void>> = {
  "sc.new": () => { void newTab(); },
  "sc.open": () => openWithDialog(),
  "sc.openFolder": () => openFolder(),
  "sc.save": () => { if (activeTab.value) void saveTab(activeTab.value); },
  "sc.saveAll": () => saveAll(),
  "sc.closeTab": () => { if (tabsState.activeId !== null) requestClose(tabsState.activeId); },
  "sc.findWindow": () => openFindWindow(),
  "sc.commandPalette": () => togglePalette(true),
  "sc.sidebar": () => { settings.sidebarVisible = !settings.sidebarVisible; },
  "sc.comment": () => editorToggleComment(),
  "sc.format": () => formatDocument(),
  "sc.zoom": () => zoomIn(),
  "sc.settings": () => toggleSettings(),
  "sc.drag": () => {},
};

/** 主页快捷键的英文搜索别名 */
const shortcutKeywords: Record<string, string> = {
  "sc.new": "new file 新建",
  "sc.open": "open 打开",
  "sc.openFolder": "open folder 打开文件夹",
  "sc.save": "save 保存",
  "sc.saveAll": "save all 全部保存",
  "sc.closeTab": "close tab 关闭",
  "sc.findWindow": "find 查找",
  "sc.commandPalette": "command palette 命令面板",
  "sc.sidebar": "sidebar 侧边栏",
  "sc.comment": "comment 注释",
  "sc.format": "format json 格式化",
  "sc.zoom": "zoom 字号",
  "sc.settings": "settings 设置",
  "sc.drag": "drag 拖拽",
};

const MOD = isMac ? "⌘" : "Ctrl+";
registerCommands([
  // 标题栏菜单专用命令：不在命令面板中展示（hideInPalette）
  { id: "file.new", title: t("palette.cmd.newFile"), group: t("palette.groupFile"), shortcut: "⌘N", keywords: "new untitled", hideInPalette: true, run: () => newTab() },
  { id: "file.open", title: t("palette.cmd.openFile"), group: t("palette.groupFile"), shortcut: "⌘O", keywords: "open file", hideInPalette: true, run: () => openWithDialog() },
  { id: "file.openFolder", title: t("palette.cmd.openFolder"), group: t("palette.groupFile"), shortcut: "⇧⌘O", keywords: "folder workspace", hideInPalette: true, run: () => openFolder() },
  { id: "file.save", title: t("palette.cmd.save"), group: t("palette.groupFile"), shortcut: "⌘S", keywords: "save", hideInPalette: true, run: () => { if (activeTab.value) saveTab(activeTab.value); } },
  { id: "file.saveAs", title: t("palette.cmd.saveAs"), group: t("palette.groupFile"), shortcut: "⇧⌘S", keywords: "save as", hideInPalette: true, run: () => { if (activeTab.value) saveTabAs(activeTab.value); } },
  { id: "file.saveAll", title: t("palette.cmd.saveAll"), group: t("palette.groupFile"), shortcut: "⌥⌘S", keywords: "save all", hideInPalette: true, run: () => saveAll() },
  { id: "file.print", title: t("palette.cmd.print"), group: t("palette.groupFile"), shortcut: `${MOD}P`, keywords: "print 打印", separatorBefore: true, hideInPalette: true, run: () => printDocument() },
  { id: "edit.undo", title: t("palette.cmd.undo"), group: t("palette.groupEdit"), shortcut: `${MOD}Z`, keywords: "undo", hideInPalette: true, run: () => editorUndo() },
  { id: "edit.redo", title: t("palette.cmd.redo"), group: t("palette.groupEdit"), shortcut: isMac ? "⇧⌘Z" : "Ctrl+Shift+Z", keywords: "redo", hideInPalette: true, run: () => editorRedo() },
  { id: "edit.cut", title: t("palette.cmd.cut"), group: t("palette.groupEdit"), shortcut: `${MOD}X`, keywords: "cut", separatorBefore: true, hideInPalette: true, run: () => { void editorCut(); } },
  { id: "edit.copy", title: t("palette.cmd.copy"), group: t("palette.groupEdit"), shortcut: `${MOD}C`, keywords: "copy", hideInPalette: true, run: () => { void editorCopy(); } },
  { id: "edit.paste", title: t("palette.cmd.paste"), group: t("palette.groupEdit"), shortcut: `${MOD}V`, keywords: "paste", hideInPalette: true, run: () => { void editorPaste(); } },
  { id: "edit.find", title: t("palette.cmd.find"), group: t("palette.groupEdit"), shortcut: `${MOD}F`, keywords: "find search replace", separatorBefore: true, hideInPalette: true, run: () => openFindWindow() },
  { id: "edit.replace", title: t("palette.cmd.replace"), group: t("palette.groupEdit"), keywords: "replace 替换", hideInPalette: true, run: () => openReplaceWindow() },
  { id: "edit.formatJson", title: t("palette.cmd.formatJson"), group: t("palette.groupEdit"), shortcut: "⇧⌥F", keywords: "format json pretty", separatorBefore: true, hideInPalette: true, run: () => formatDocument() },
  { id: "view.zoomIn", title: t("palette.cmd.zoomIn"), group: t("palette.groupView"), shortcut: isMac ? "⌘=" : "Ctrl+=", keywords: "zoom in 放大", hideInPalette: true, run: () => zoomIn() },
  { id: "view.zoomOut", title: t("palette.cmd.zoomOut"), group: t("palette.groupView"), shortcut: `${MOD}-`, keywords: "zoom out 缩小", hideInPalette: true, run: () => zoomOut() },
  { id: "view.wordWrap", title: t("palette.cmd.wordWrap"), group: t("palette.groupView"), keywords: "word wrap 自动换行", checked: () => settings.wordWrap, hideInPalette: true, run: () => { settings.wordWrap = !settings.wordWrap; } },
  { id: "view.indentGuides", title: t("palette.cmd.indentGuides"), group: t("palette.groupView"), keywords: "indent guides 缩进参考线", separatorBefore: true, checked: () => settings.indentGuides, hideInPalette: true, run: () => { settings.indentGuides = !settings.indentGuides; } },
  { id: "palette.commands", title: t("palette.cmd.commandPalette"), group: t("palette.groupView"), shortcut: "⇧⌘P", keywords: "command palette", hideInPalette: true, run: () => togglePalette(true) },
  // 命令面板内容：主页快捷键列表（标题/键帽/说明与欢迎页一致）
  ...SHORTCUTS.map((s): PaletteCommand => ({
    id: s.label,
    title: t(s.label),
    group: t("palette.groupShortcut"),
    shortcut: s.k,
    keyLabel: s.keyLabel,
    keywords: shortcutKeywords[s.label],
    run: shortcutRun[s.label] ?? (() => {}),
  })),
] as PaletteCommand[]);

// ---------- 键盘快捷键（Notepad++ 风格） ----------
function onKeydown(e: KeyboardEvent) {
  // 命令面板打开时只由面板自身处理键盘（Esc 在其捕获阶段已 stopPropagation）
  if (ui.showPalette) return;

  const mod = e.metaKey || e.ctrlKey;
  const key = e.key.toLowerCase();

  // 命令面板（面板自身在捕获阶段处理 Esc/导航，这里只管打开）
  if (mod && e.shiftKey && !e.altKey && key === "p") {
    e.preventDefault();
    togglePalette(true);
    return;
  }

  if (mod && !e.shiftKey && !e.altKey && key === "s") {
    e.preventDefault();
    if (activeTab.value) saveTab(activeTab.value);
  } else if (mod && e.shiftKey && !e.altKey && key === "s") {
    e.preventDefault();
    if (activeTab.value) saveTabAs(activeTab.value);
  } else if (mod && e.altKey && key === "s") {
    e.preventDefault();
    saveAll();
  } else if (mod && !e.shiftKey && !e.altKey && key === "n") {
    e.preventDefault();
    newTab();
  } else if (mod && !e.shiftKey && !e.altKey && key === "o") {
    e.preventDefault();
    openWithDialog();
  } else if (mod && !e.shiftKey && !e.altKey && key === "p") {
    e.preventDefault();
    printDocument();
  } else if (mod && e.shiftKey && !e.altKey && key === "o") {
    e.preventDefault();
    openFolder();
  } else if (mod && !e.shiftKey && !e.altKey && key === "w") {
    e.preventDefault();
    if (tabsState.activeId !== null) requestClose(tabsState.activeId);
  } else if (mod && e.shiftKey && !e.altKey && key === "w") {
    e.preventDefault();
    requestCloseAll();
  } else if (mod && key === "f") {
    e.preventDefault();
    openFindWindow();
  } else if (key === "f3") {
    e.preventDefault();
    if (e.shiftKey) findPrevMatch();
    else findNextMatch();
  } else if (e.shiftKey && e.altKey && !mod && e.code === "KeyF") {
    // ⇧⌥F：格式化
    e.preventDefault();
    formatDocument();
  } else if (mod && (key === "=" || key === "+")) {
    e.preventDefault();
    zoomIn();
  } else if (mod && key === "-") {
    e.preventDefault();
    zoomOut();
  } else if (mod && key === "0") {
    e.preventDefault();
    zoomReset();
  } else if (mod && key === "b") {
    e.preventDefault();
    settings.sidebarVisible = !settings.sidebarVisible;
  } else if (mod && e.shiftKey && !e.altKey && key === "v") {
    // Markdown 预览：编辑 / 全屏预览 / 分屏循环（非 Markdown 标签下切换无效果）
    e.preventDefault();
    cycleMdPreview();
  } else if (mod && key === ",") {
    e.preventDefault();
    toggleSettings();
  }
}

// ---------- 拖拽文件 / 文件夹 ----------
let unlistenDrag: (() => void) | null = null;
let uninstallTip: (() => void) | null = null;

/** 拖入文件在编辑器打开；拖入文件夹作为根加入资源管理器（不再按文本文件读取） */
async function handleDroppedPaths(paths: string[]): Promise<void> {
  if (!paths.length) return;
  try {
    const { files, dirs } = await classifyDroppedPaths(paths);
    if (dirs.length) {
      settings.sidebarVisible = true;
      for (const dir of dirs) {
        try {
          await loadRoot(dir);
        } catch (e) {
          notify(typeof e === "string" ? e : String(e), true);
        }
      }
    }
    if (files.length) await openFiles(files);
  } catch (e) {
    notify(typeof e === "string" ? e : String(e), true);
  }
}

onMounted(async () => {
  initVisualSettings();
  updater.initUpdater();
  uninstallTip = installGlobalTooltip();
  window.addEventListener("keydown", onKeydown);
  initFindBridge();
  // 恢复上次会话（只同步读激活标签，其余标签懒加载）
  initSessionAutosave();
  // 等恢复完成再结束 Splash；极端情况下 5s 兜底，避免恢复异常卡住启动画面
  await Promise.race([
    restoreSession().catch((e) => console.error("[Session] 恢复失败:", e)),
    new Promise<void>((resolve) => {
      restoreFallback = window.setTimeout(resolve, 5000);
    }),
  ]);
  clearTimeout(restoreFallback);
  (window as Window & { __dismissBootSplash?: () => void }).__dismissBootSplash?.();
  try {
    unlistenDrag = await getCurrentWebview().onDragDropEvent((event) => {
      if (event.payload.type !== "drop") return;
      void handleDroppedPaths(event.payload.paths);
    });
  } catch (e) {
    console.warn("drag-drop 不可用", e);
  }
});

onBeforeUnmount(() => {
  window.removeEventListener("keydown", onKeydown);
  unlistenDrag?.();
  uninstallTip?.();
});
</script>

<template>
  <div class="h-full flex flex-col bg-app text-main">
    <TitleBar />
    <div class="flex flex-1 min-h-0 main-row">
      <template v-if="settings.sidebarVisible">
        <FileTree @close-folder="closeFolder" />
        <div class="sidebar-resizer" @mousedown.prevent="startSidebarResize"></div>
      </template>
      <div class="flex-1 flex flex-col min-w-0 min-h-0 right-col">
        <!-- 独立菜单栏：位于标题栏与标签栏之间；侧边栏/更多按钮仍在标题栏原位 -->
        <MenuBar
          @new="newTab"
          @open="openWithDialog"
          @open-folder="openFolder"
          @save="activeTab && saveTab(activeTab)"
          @save-as="activeTab && saveTabAs(activeTab)"
          @save-all="saveAll"
        />
        <TabBar
          @close="requestClose"
          @close-others="requestCloseOthers"
          @close-all="requestCloseAll"
        />
        <div class="flex-1 min-h-0 relative editor-stage">
          <ImagePreview v-if="activeTab?.kind === 'image'" :tab="activeTab" />
          <EditorPane v-else-if="tabsState.tabs.length" />
          <Welcome v-else @open="openWithDialog" @open-folder="openFolder" @open-path="openPath" />
        </div>
      </div>
    </div>
    <StatusBar v-if="settings.toolbar.statusBar" />
    <ConfirmModal />
    <Toast />
    <GlobalTooltip />
    <SettingsPanel v-if="ui.showSettings" />
    <UpdateCenter v-if="ui.showUpdateCenter" />
    <ToolsPanel v-if="ui.showTools" />
    <CommandPalette v-if="ui.showPalette" />
  </div>
</template>

<style scoped>
.sidebar-resizer {
  position: relative;
  width: 3px;
  flex-shrink: 0;
  cursor: col-resize;
  background: transparent;
  z-index: 1;
}
.sidebar-resizer::after {
  content: "";
  position: absolute;
  inset: 0 1px 0 0;
  background: transparent;
  transition: background-color 0.15s ease;
}
.sidebar-resizer:hover::after {
  background: var(--accent);
  opacity: 0.55;
}
</style>

