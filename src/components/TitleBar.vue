<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { settings, cycleTheme } from "@/stores/settings";
import { ui, toggleSettings, toggleUpdateCenter, toggleTools } from "@/stores/ui";
import { updater } from "@/stores/updater";
import { paletteCommands, type PaletteCommand } from "@/stores/commands";
import { openExternal } from "@/commands";
import { t } from "@/i18n";
import { isMac, convertShortcut, shortcutKeys } from "@/utils/platform";
import { getCurrentWindow } from "@tauri-apps/api/window";
import ShortcutHint from "./ShortcutHint.vue";
import ThemeIcon from "./ThemeIcon.vue";

const REPO_LINKS = {
  github: "https://github.com/jingxuehui/NotePlus-Plus",
  gitee: "https://gitee.com/jingxuehui/NotePlus-Plus",
};

function openRepo(url: string) {
  openExternal(url).catch((e) => console.error("打开仓库链接失败", e));
}

// ---------- Windows 自定义窗控（macOS 由系统红绿灯负责） ----------
// 点击时再取窗口：浏览器调试（pnpm dev）没有 Tauri 运行时，setup 阶段调用会抛错导致整页白屏
function winMinimize() { void getCurrentWindow().minimize(); }
function winMaxToggle() { void getCurrentWindow().toggleMaximize(); }
function winClose() { void getCurrentWindow().close(); }

/** 按设置中的拖拽顺序排列右侧入口 */
function orderOf(key: string): number {
  const i = settings.toolbarOrder.indexOf(key);
  return i < 0 ? 90 : i;
}

const { hasUpdate, isDownloaded, updateVersion } = updater;

/** dbx 风格：有更新时按钮变成带文字的操作按钮，否则保持安静的图标按钮 */
const updateTitle = computed(() => {
  if (isDownloaded.value) return t("titlebar.updateDownloaded", { v: updateVersion.value });
  if (hasUpdate.value) return t("titlebar.updateAvailable", { v: updateVersion.value });
  return t("titlebar.checkUpdate");
});

async function onUpdateClick() {
  if (isDownloaded.value) {
    await updater.install();
    return;
  }
  // 先打开更新中心，由弹窗自己在挂载后异步加载，避免请求阻塞页面出现
  toggleUpdateCenter(true);
}

// ---------- 标题栏菜单：文件 / 编辑 / 更多 ----------
type HeaderMenu = "file" | "edit" | "view" | "more";
const openMenu = ref<HeaderMenu | null>(null);
const menuPos = ref({ x: 0, y: 0 });
// 最大化后 macOS 不再绘制系统红绿灯，收窄占位让左侧菜单整体左移
const maximized = ref(false);
let unlistenResize: (() => void) | null = null;

function menuCommands(prefix: string): PaletteCommand[] {
  return paletteCommands.filter((c) => c.id.startsWith(prefix));
}
const fileCommands = menuCommands("file.");
const editCommands = menuCommands("edit.");
const viewCommands = menuCommands("view.");

function currentCommands(): PaletteCommand[] {
  if (openMenu.value === "file") return fileCommands;
  if (openMenu.value === "edit") return editCommands;
  return viewCommands;
}

const menuRows = computed(() => {
  const rows: Array<{ id: string; cmd?: PaletteCommand; separator?: boolean }> = [];
  for (const cmd of currentCommands()) {
    if (cmd.separatorBefore) rows.push({ id: `${cmd.id}-sep`, separator: true });
    rows.push({ id: cmd.id, cmd });
  }
  return rows;
});

function toggleMenu(kind: HeaderMenu, e: MouseEvent) {
  if (openMenu.value === kind) { openMenu.value = null; return; }
  const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
  menuPos.value = { x: Math.min(rect.left, window.innerWidth - 200), y: rect.bottom + 4 };
  openMenu.value = kind;
}
function runMenuCommand(cmd: PaletteCommand) {
  openMenu.value = null;
  void cmd.run();
}

/** 菜单快捷键统一显示为 ?+? 形式：macOS 用符号键帽，Windows 用 Ctrl/Shift/Alt */
function menuShortcut(s?: string): string {
  if (!s) return "";
  return isMac ? shortcutKeys(s).flat().join("+") : convertShortcut(s);
}
function openTools() {
  openMenu.value = null;
  toggleTools(true);
}
function onMenuDocClick(e: MouseEvent) {
  const target = e.target as HTMLElement;
  if (openMenu.value && !target.closest(".menu-trigger") && !target.closest(".header-menu")) {
    openMenu.value = null;
  }
}
onMounted(() => {
  document.addEventListener("mousedown", onMenuDocClick);
  const win = getCurrentWindow();
  void win.isMaximized().then((v) => { maximized.value = v; }).catch(() => {});
  void win.onResized(() => {
    void win.isMaximized().then((v) => { maximized.value = v; }).catch(() => {});
  }).then((unlisten) => { unlistenResize = unlisten; }).catch(() => {});
});
onBeforeUnmount(() => {
  document.removeEventListener("mousedown", onMenuDocClick);
  unlistenResize?.();
});
</script>

<template>
  <!-- 自绘标题栏：红绿灯由系统绘制在左侧，工具栏按钮与标题同一行 -->
  <div class="titlebar" data-tauri-drag-region>
    <!-- 红绿灯 + 系统原生标题占用的区域，标题由系统绘制，避免重复；Windows 无红绿灯，窄占位 -->
    <div
      class="traffic-light-space"
      :class="{ 'tl-space-win': !isMac, 'tl-space-max': isMac && maximized }"
      data-tauri-drag-region
    ></div>

    <!-- 侧边栏 / 更多：保留在标题栏原位 -->
    <div class="titlebar-left-toolbar">
      <span
        v-if="settings.toolbar.sidebar"
        class="icon-btn"
        :class="{ active: settings.sidebarVisible }"
        :title="t('titlebar.sidebar')"
        @click="settings.sidebarVisible = !settings.sidebarVisible"
      >
        <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4">
          <rect x="1.5" y="2.5" width="13" height="11" rx="2" />
          <line x1="6" y1="2.5" x2="6" y2="13.5" />
        </svg>
      </span>
      <span
        v-if="settings.toolbar.fileMenu"
        class="menu-trigger menu-text"
        :class="{ active: openMenu === 'file' }"
        :title="t('palette.groupFile')"
        @click="toggleMenu('file', $event)"
      >
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round">
          <path d="M9 1.5H4a1.5 1.5 0 0 0-1.5 1.5v10A1.5 1.5 0 0 0 4 14.5h8A1.5 1.5 0 0 0 13.5 13V6L9 1.5z" />
          <path d="M9 1.5V6h4.5" />
        </svg>
        <span>{{ t("palette.groupFile") }}</span>
      </span>
      <span
        v-if="settings.toolbar.editMenu"
        class="menu-trigger menu-text"
        :class="{ active: openMenu === 'edit' }"
        :title="t('palette.groupEdit')"
        @click="toggleMenu('edit', $event)"
      >
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
          <path d="M11.2 2.4l2.4 2.4-8 8-3.2.8.8-3.2 8-8z" /><path d="M9.8 3.8l2.4 2.4" />
        </svg>
        <span>{{ t("palette.groupEdit") }}</span>
      </span>
      <span
        v-if="settings.toolbar.viewMenu"
        class="menu-trigger menu-text"
        :class="{ active: openMenu === 'view' }"
        :title="t('palette.groupView')"
        @click="toggleMenu('view', $event)"
      >
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
          <path d="M1.5 8s2.4-4 6.5-4 6.5 4 6.5 4-2.4 4-6.5 4-6.5-4-6.5-4z" />
          <circle cx="8" cy="8" r="1.8" />
        </svg>
        <span>{{ t("palette.groupView") }}</span>
      </span>
      <span
        v-if="settings.toolbar.moreMenu"
        class="menu-trigger menu-text more-trigger"
        :class="{ active: openMenu === 'more' }"
        :title="t('titlebar.more')"
        @click="toggleMenu('more', $event)"
      >
        <span>{{ t("titlebar.more") }}</span>
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="m4 6 4 4 4-4" />
        </svg>
      </span>
    </div>

    <div class="titlebar-fill" data-tauri-drag-region></div>

    <!-- 更新中心入口 -->
    <span
      v-if="settings.toolbar.updateButton"
      class="update-trigger"
      :class="{ 'has-update': hasUpdate }"
      :style="{ order: orderOf('updateButton') }"
      :title="updateTitle"
      @click="onUpdateClick"
    >
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M20 16.58A5 5 0 0 0 18 7h-1.26A8 8 0 1 0 4 15.25" />
        <path d="M12 13v8" /><path d="m8 17 4 4 4-4" />
      </svg>
      <span v-if="hasUpdate">{{ t("titlebar.update") }}</span>
    </span>

    <!-- 仓库快捷入口：GitHub / Gitee -->
    <span
      v-if="settings.toolbar.github"
      class="icon-btn repo-link"
      :style="{ order: orderOf('github') }"
      :title="t('titlebar.github')"
      @click="openRepo(REPO_LINKS.github)"
    >
      <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M12 .3a12 12 0 0 0-3.79 23.4c.6.1.82-.26.82-.58v-2.04c-3.34.73-4.04-1.61-4.04-1.61-.55-1.39-1.34-1.76-1.34-1.76-1.09-.74.08-.73.08-.73 1.2.08 1.84 1.24 1.84 1.24 1.07 1.83 2.81 1.3 3.5 1 .1-.78.42-1.31.76-1.61-2.67-.3-5.47-1.33-5.47-5.93 0-1.31.47-2.38 1.24-3.22-.14-.3-.54-1.52.1-3.18 0 0 1.01-.32 3.3 1.23a11.5 11.5 0 0 1 6 0c2.28-1.55 3.29-1.23 3.29-1.23.64 1.66.24 2.88.12 3.18.77.84 1.23 1.91 1.23 3.22 0 4.61-2.81 5.63-5.48 5.93.43.37.82 1.1.82 2.22v3.29c0 .32.22.69.83.57A12 12 0 0 0 12 .3z" />
      </svg>
    </span>
    <span
      v-if="settings.toolbar.gitee"
      class="icon-btn repo-link gitee"
      :style="{ order: orderOf('gitee') }"
      :title="t('titlebar.gitee')"
      @click="openRepo(REPO_LINKS.gitee)"
    >
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M20.5 11.6a8.5 8.5 0 1 0-2.6 6.1" />
        <path d="M20.5 11.6v6.1h-6.1" />
      </svg>
    </span>

    <!-- 右上角主题切换：点击按 亮色 / 暗色 / 跟随系统 循环 -->
    <span
      v-if="settings.toolbar.themeToggle"
      class="icon-btn theme-toggle"
      :style="{ order: orderOf('themeToggle') }"
      :title="t('titlebar.theme')"
      @click="cycleTheme"
    >
      <ThemeIcon :key="settings.themeChoice" class="theme-icon-anim" :mode="settings.themeChoice" :size="17" />
    </span>

    <!-- 快捷键提示（紧邻设置入口左侧） -->
    <ShortcutHint v-if="settings.toolbar.shortcutHint" :style="{ order: orderOf('shortcutHint') }" />

    <!-- 右上角设置入口（与其他工具栏按钮一致的透明样式） -->
    <span
      v-if="settings.toolbar.systemSettings"
      class="settings-trigger"
      :class="{ active: ui.showSettings }"
      :style="{ order: orderOf('systemSettings') }"
      :title="t('titlebar.settings')"
      @click="toggleSettings()"
    >
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
        <rect x="8.6" y="2.6" width="6.8" height="18.8" rx="3.4" />
        <rect x="8.6" y="2.6" width="6.8" height="18.8" rx="3.4" transform="rotate(60 12 12)" />
        <rect x="8.6" y="2.6" width="6.8" height="18.8" rx="3.4" transform="rotate(120 12 12)" />
        <circle cx="12" cy="12" r="3.2" />
      </svg>
    </span>

    <!-- Windows 自定义窗控：最小化 / 最大化 / 关闭 -->
    <div v-if="!isMac" class="win-controls">
      <button class="win-btn" @click="winMinimize">
        <svg width="12" height="12" viewBox="0 0 12 12" stroke="currentColor" stroke-width="1.2"><line x1="1" y1="6" x2="11" y2="6" /></svg>
      </button>
      <button class="win-btn" @click="winMaxToggle">
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.2"><rect x="1.5" y="1.5" width="9" height="9" rx="1" /></svg>
      </button>
      <button class="win-btn win-close" @click="winClose">
        <svg width="12" height="12" viewBox="0 0 12 12" stroke="currentColor" stroke-width="1.2"><line x1="1.5" y1="1.5" x2="10.5" y2="10.5" /><line x1="10.5" y1="1.5" x2="1.5" y2="10.5" /></svg>
      </button>
    </div>
  </div>

  <Teleport to="body">
    <div v-if="openMenu" class="header-menu" :style="{ left: menuPos.x + 'px', top: menuPos.y + 'px' }">
      <template v-if="openMenu === 'file' || openMenu === 'edit' || openMenu === 'view'">
        <template v-for="row in menuRows" :key="row.id">
          <div>
            <div v-if="row.separator" class="menu-separator"></div>
            <button v-else-if="row.cmd" class="menu-item" @click="runMenuCommand(row.cmd)">
              <span class="menu-check">{{ row.cmd.checked?.() ? "✓" : "" }}</span>
              <span>{{ row.cmd.title }}</span>
              <span v-if="row.cmd.shortcut" class="menu-shortcut">{{ menuShortcut(row.cmd.shortcut) }}</span>
            </button>
          </div>
        </template>
      </template>
      <template v-else>
        <button v-if="settings.toolbar.tools" class="menu-item" @click="openTools">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
            <path d="M14.7 6.3a2.4 2.4 0 0 0-3.4 3.4L5 16v3h3l6.3-6.3a2.4 2.4 0 0 0 3.4-3.4l-2-2z" />
            <path d="M4 4h6M4 4v6" />
          </svg>
          <span>{{ t("more.tools") }}</span>
        </button>
        <div v-if="!settings.toolbar.tools" class="menu-empty">{{ t("more.noTools") }}</div>
      </template>
    </div>
  </Teleport>
</template>

<style scoped>
/* 标题栏整体放大：按钮/图标随 40px 行高等比提升 */
.titlebar .icon-btn,
.titlebar .update-trigger,
.titlebar .settings-trigger {
  width: 30px;
  height: 30px;
}
.titlebar .icon-btn svg { width: 17px; height: 17px; }
.titlebar .update-trigger.has-update { width: auto; }
.titlebar .repo-link.gitee svg { width: 18px; height: 18px; }
.titlebar .theme-toggle .theme-icon-anim { width: 19px; height: 19px; }
.titlebar {
  display: flex;
  align-items: center;
  height: 35px;
  flex-shrink: 0;
  padding-right: 10px;
  background: var(--chrome);
  border-bottom: 1px solid var(--border);
  user-select: none;
}
.traffic-light-space {
  /* 红绿灯占位（标题已移除）；位置由 tauri.conf.json 的 trafficLightPosition 控制 */
  width: 90px;
  flex-shrink: 0;
  align-self: stretch;
  pointer-events: none;
}
/* Windows：无边框窗口没有红绿灯，占位收窄并恢复事件（拖拽区） */
.traffic-light-space.tl-space-win {
  width: auto;
  padding: 0 14px;
  pointer-events: auto;
}
/* 最大化后系统不再绘制红绿灯，占位收窄让左侧菜单向左贴合 */
.traffic-light-space.tl-space-max {
  width: 8px;
}
.win-controls {
  display: flex;
  align-self: stretch;
  margin-right: -10px;
  flex-shrink: 0;
  /* 右侧其它按钮带 order 排序，窗控必须强制排到最后（窗口最右） */
  order: 9999;
}
.win-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  padding: 0;
  border: none;
  background: transparent;
  color: var(--muted);
  cursor: pointer;
}
.win-btn:hover {
  background: var(--hover);
  color: var(--text);
}
.win-btn.win-close:hover {
  background: #e81123;
  color: #fff;
}
.titlebar-left-toolbar {
  display: flex;
  align-items: center;
  gap: 0.5px;
  flex-shrink: 0;
}
/* 侧边栏按钮与"文件"菜单之间留出更明显的间距 */
.titlebar-left-toolbar > .icon-btn {
  margin-right: 10px;
}
.titlebar-fill {
  flex: 1;
  align-self: stretch;
}
/* 右侧图标组（更新 / 仓库 / 主题 / 快捷键 / 设置 / Windows 窗控）加大彼此间距；
   用兄弟选择器只作用于填充区之后的元素，不影响左侧工具栏与红绿灯占位 */
.titlebar > .titlebar-fill ~ * {
  margin-left: 8px;
}
.update-trigger {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  width: 30px;
  height: 30px;
  padding: 0;
  border: 1px solid transparent;
  border-radius: var(--ui-radius, 6px);
  background: transparent;
  color: var(--text);
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  flex-shrink: 0;
}
.update-trigger:hover { background: var(--hover); }
.update-trigger.has-update {
  width: auto;
  padding: 0 10px;
  border-color: var(--accent);
  background: var(--accent);
  /* 文字取面板底色：暗色主题用深色、亮色主题用白色，自动适配各种强调色 */
  color: var(--panel);
}
.update-trigger.has-update:hover { background: var(--accent); filter: brightness(1.12); }
.repo-link.gitee {
  color: #d8573f;
}
.repo-link.gitee:hover {
  color: #e8624a;
}
.icon-btn.theme-toggle {
  padding: 0;
  border: none;
  background: transparent;
}
.theme-icon-anim {
  animation: theme-icon-in 260ms cubic-bezier(0.22, 1, 0.36, 1) both;
}
@keyframes theme-icon-in {
  0% {
    opacity: 0;
    transform: rotate(-18deg) scale(0.72);
  }
  100% {
    opacity: 1;
    transform: rotate(0) scale(1);
  }
}
.settings-trigger {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  margin-left: 2px;
  border-radius: var(--ui-radius, 6px);
  color: var(--muted);
  cursor: pointer;
  flex-shrink: 0;
  transition: background 0.15s, color 0.15s;
}
.settings-trigger:hover {
  background: var(--hover);
  color: var(--text);
}
.settings-trigger.active {
  color: var(--accent);
}
.menu-trigger {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 30px;
  padding: 0 8px;
  border-radius: var(--ui-radius, 6px);
  color: var(--muted);
  font-size: 13px;
  cursor: pointer;
  flex-shrink: 0;
  transition: background 0.15s, color 0.15s;
}
.menu-trigger.menu-text {
  gap: 6px;
  padding: 0 10px;
  color: var(--text);
  font-weight: 700;
}
/* 静默态图标随文字（弱化灰），悬停时再点亮为强调色 */
.menu-trigger.menu-text svg { width: 16px; height: 16px; color: var(--muted); }
.menu-trigger.menu-text.more-trigger svg { color: var(--muted); }
/* hover / 展开中：强调色淡底 + 强调色文字（图标同步亮起），与原生菜单观感一致 */
.menu-trigger:hover,
.menu-trigger.active {
  background: var(--accent-tint);
  color: var(--accent);
}
.menu-trigger.menu-text:hover svg,
.menu-trigger.menu-text.active svg {
  color: var(--accent);
}
.header-menu {
  position: fixed;
  z-index: 80;
  min-width: 180px;
  padding: 4px;
  background: var(--popup-bg);
  border: 1px solid var(--border);
  border-radius: var(--ui-radius, 6px);
  box-shadow: 0 10px 30px rgba(0, 0, 0, 0.45);
}
.menu-item {
  display: flex;
  align-items: center;
  justify-content: flex-start;
  gap: 8px;
  width: 100%;
  height: 30px;
  padding: 0 10px;
  border: none;
  border-radius: var(--ui-radius, 6px);
  background: transparent;
  color: var(--text);
  font-size: 12px;
  text-align: left;
  cursor: pointer;
}
.menu-check {
  width: 12px;
  flex-shrink: 0;
  color: var(--accent);
  font-size: 12px;
}
.menu-separator {
  height: 1px;
  margin: 4px 6px;
  background: var(--border);
  opacity: 0.6;
}
.menu-item svg { color: var(--muted); }
.menu-item:hover { background: var(--hover); }
.menu-item:hover svg { color: var(--accent); }
.menu-shortcut {
  color: var(--muted);
  font-size: 11px;
  margin-left: auto;
}
.menu-empty {
  padding: 8px 10px;
  color: var(--muted);
  font-size: 12px;
  white-space: nowrap;
}
</style>
