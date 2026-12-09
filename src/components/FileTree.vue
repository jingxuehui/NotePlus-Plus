<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, watch } from "vue";
import { type FileNode, revealInFinder, searchFiles, listDirFiles } from "@/commands";
import {
  treeState,
  refresh,
  setShowHidden,
  loadRoot,
  removeRoot,
  deleteEntry,
  startInlineRename,
  startInlineCreate,
} from "@/stores/filetree";
import {
  openFolderWithDialog,
  openPath,
  tabsState,
  removeTab,
  saveTab,
} from "@/stores/tabs";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { confirmChoice } from "@/stores/ui";
import { settings } from "@/stores/settings";
import { notify } from "@/stores/toast";
import { t } from "@/i18n";
import { dirName, normalizePath } from "@/utils/path";
import TreeItem from "./TreeItem.vue";
import FileDocIcon from "./FileDocIcon.vue";

const emit = defineEmits<{ "close-folder": [] }>();

// ---------- 搜索 ----------
const searchOpen = ref(false);
const searchInput = ref<HTMLInputElement | null>(null);
const searchQuery = ref("");
const searchResults = ref<FileNode[]>([]);
const searching = ref(false);
const expandedDirs = ref<Set<string>>(new Set());
const dirFiles = ref<Record<string, FileNode[]>>({});
let searchTimer: number | undefined;

watch(searchQuery, (query) => {
  window.clearTimeout(searchTimer);
  expandedDirs.value = new Set();
  dirFiles.value = {};
  if (!query.trim()) {
    searchResults.value = [];
    searching.value = false;
    return;
  }
  searching.value = true;
  searchTimer = window.setTimeout(async () => {
    try {
      searchResults.value = await searchFiles(
        treeState.roots,
        query,
        treeState.showHidden,
        300
      );
    } catch (e) {
      notify(typeof e === "string" ? e : String(e), true);
      searchResults.value = [];
    } finally {
      searching.value = false;
    }
  }, 220);
});

function clearSearch() {
  searchQuery.value = "";
  void nextTick(() => searchInput.value?.focus());
}

function openSearch() {
  searchOpen.value = true;
  void nextTick(() => searchInput.value?.focus());
}

function closeSearch() {
  searchOpen.value = false;
  searchQuery.value = "";
  window.clearTimeout(searchTimer);
  searching.value = false;
  searchResults.value = [];
  expandedDirs.value = new Set();
  dirFiles.value = {};
}

function onSearchKeydown(e: KeyboardEvent) {
  if (e.key === "Escape") closeSearch();
}

onBeforeUnmount(() => window.clearTimeout(searchTimer));

async function openSearchResult(node: FileNode) {
  if (node.is_dir) {
    const next = new Set(expandedDirs.value);
    if (next.has(node.path)) {
      next.delete(node.path);
      expandedDirs.value = next;
      return;
    }
    next.add(node.path);
    expandedDirs.value = next;
    if (!dirFiles.value[node.path]) {
      try {
        dirFiles.value = {
          ...dirFiles.value,
          [node.path]: await listDirFiles(node.path, treeState.showHidden, 500),
        };
      } catch (e) {
        notify(typeof e === "string" ? e : String(e), true);
      }
    }
    return;
  }
  try {
    await openPath(node.path);
  } catch (e) {
    notify(typeof e === "string" ? e : String(e), true);
  }
}

async function pickFolder() {
  const dir = await openFolderWithDialog();
  if (!dir) return;
  try {
    await loadRoot(dir);
  } catch (e) {
    notify(typeof e === "string" ? e : String(e), true);
  }
}

// ---------- 右键菜单：新建文件 / 新建文件夹 / 关闭该根 ----------
interface MenuState {
  x: number;
  y: number;
  targetDir: string;
  /** 被右键的节点路径（删除操作使用） */
  nodePath: string;
  nodeName: string;
  isDir: boolean;
  root: string | null;
}

const menu = ref<MenuState | null>(null);

function onContextMenu(node: FileNode, e: MouseEvent) {
  const root = treeState.roots.find((r) => normalizePath(r) === normalizePath(node.path)) ?? null;
  treeState.contextPath = node.path;
  menu.value = {
    x: e.clientX,
    y: e.clientY,
    targetDir: node.is_dir ? node.path : dirName(node.path),
    nodePath: node.path,
    nodeName: node.name,
    isDir: node.is_dir,
    root,
  };
}

function closeMenu() {
  menu.value = null;
  treeState.contextPath = null;
}

/** 新建 / 重命名改为文件树行内输入 */
function beginCreate(isDir: boolean) {
  if (!menu.value) return;
  const dir = menu.value.targetDir;
  closeMenu();
  startInlineCreate(dir, isDir);
}

function beginRename() {
  if (!menu.value) return;
  const { nodePath, nodeName } = menu.value;
  closeMenu();
  startInlineRename(nodePath, nodeName);
}

/** 复制节点绝对路径 */
async function copyNodePath() {
  const path = menu.value?.nodePath;
  closeMenu();
  if (!path) return;
  try {
    await writeText(path);
    notify(t("common.copied"), false);
  } catch {
    notify(t("common.copyFailed"), true);
  }
}

/** 在 Finder / 资源管理器中显示（Rust 命令已按平台适配） */
async function revealSelected() {
  const path = menu.value?.nodePath;
  closeMenu();
  if (!path) return;
  try {
    await revealInFinder(path);
  } catch (e) {
    notify(typeof e === "string" ? e : String(e), true);
  }
}

/** 关闭单个根文件夹：确认未保存内容、关闭该文件夹内的标签、移除根节点 */
async function closeRoot(path: string) {
  const root = treeState.roots.find((r) => normalizePath(r) === normalizePath(path));
  if (!root) return;

  const inFolder = tabsState.tabs.filter((tab) => {
    if (!tab.path) return false;
    const p = normalizePath(tab.path);
    const r = normalizePath(root);
    return p === r || p.startsWith(`${r}/`);
  });
  const dirty = inFolder.filter((tab) => tab.dirty);
  if (dirty.length) {
    const choice = await confirmChoice(
      t("confirm.unsavedTitle"),
      dirty.length === 1
        ? t("confirm.unsavedMsg", { name: dirty[0].name })
        : t("confirm.unsavedManyMsg", { count: dirty.length }),
      [t("common.save"), t("common.dontSave"), t("common.cancel")]
    );
    if (choice === t("common.save")) {
      for (const tab of dirty) {
        if (!(await saveTab(tab))) return;
      }
    } else if (choice !== t("common.dontSave")) {
      return;
    }
  }

  for (const tab of inFolder) removeTab(tab.id);
  removeRoot(root);
}

function closeThisRoot() {
  const root = menu.value?.root;
  closeMenu();
  if (root) void closeRoot(root);
}

/** 删除被右键的文件/文件夹：先确认，再清理相关标签与树节点 */
async function deleteSelected() {
  const state = menu.value;
  if (!state) return;
  closeMenu();

  const title = state.isDir ? t("tree.deleteFolder") : t("tree.deleteFile");
  const message = t(
    state.isDir ? "tree.deleteFolderMsg" : "tree.deleteFileMsg",
    { name: state.nodeName }
  );
  const choice = await confirmChoice(
    title,
    message,
    [t("common.delete"), t("common.cancel")],
    true
  );
  if (choice !== t("common.delete")) return;

  try {
    await deleteEntry(state.nodePath, state.isDir);

    // 关闭被删除文件 / 文件夹内的标签（删除文件只匹配自身）
    const deleted = normalizePath(state.nodePath);
    const prefix = `${deleted}/`;
    const affected = tabsState.tabs.filter((tab) => {
      if (!tab.path) return false;
      const p = normalizePath(tab.path);
      return state.isDir ? p === deleted || p.startsWith(prefix) : p === deleted;
    });
    for (const tab of affected) removeTab(tab.id);
  } catch (e) {
    notify(typeof e === "string" ? e : String(e), true);
  }
}

/** 区分色色板数量（与 style.css 中 --workspace-1..6 对应） */
const TINT_COUNT = 6;
/**
 * 按根文件夹的打开顺序分配区分色：第 N 个文件夹固定第 N 种颜色，
 * 移除某个根后其余根自动重排（与参考实现的 rebuildRootColors 一致）。
 */
function workspaceIndex(path: string): number {
  const i = treeState.roots.indexOf(path);
  return ((i < 0 ? 0 : i) % TINT_COUNT) + 1;
}
function rootColor(path: string): string {
  return `var(--workspace-${workspaceIndex(path)})`;
}
function rootTint(path: string): string {
  return `var(--workspace-${workspaceIndex(path)}-tint)`;
}
</script>

<template>
  <div
    class="sidebar-pane flex flex-col shrink-0 min-h-0"
    :style="{ width: settings.sidebarWidth + 'px' }"
  >
    <div class="flex items-center h-9 px-3 gap-1 border-b border-line shrink-0">
      <template v-if="searchOpen">
        <div class="tree-search-box flex-1 min-w-0">
          <svg class="tree-search-icon" width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round">
            <circle cx="7" cy="7" r="4.2" />
            <path d="m10.2 10.2 3.2 3.2" />
          </svg>
          <input
            ref="searchInput"
            v-model="searchQuery"
            class="tree-search-input"
            type="text"
            :placeholder="t('tree.searchPlaceholder')"
            spellcheck="false"
            @keydown="onSearchKeydown"
          />
          <span v-if="searchQuery" class="tree-search-clear" :title="t('tree.clearSearch')" @click="clearSearch">×</span>
        </div>
        <span class="icon-btn" :title="t('tree.clearSearch')" @click="closeSearch">
          <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round">
            <line x1="3" y1="3" x2="13" y2="13" /><line x1="13" y1="3" x2="3" y2="13" />
          </svg>
        </span>
      </template>
      <template v-else>
      <span class="text-xs font-semibold truncate flex-1">
        {{ t("tree.explorer") }}
      </span>
      <span class="icon-btn" v-if="treeState.roots.length" :title="t('tree.searchPlaceholder')" @click="openSearch">
        <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round">
          <circle cx="7" cy="7" r="4.2" />
          <path d="m10.2 10.2 3.2 3.2" />
        </svg>
      </span>
      <span class="icon-btn" :title="t('tree.openFolder')" @click="pickFolder">
        <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4">
          <path d="M1.5 4A1.5 1.5 0 0 1 3 2.5h3l1.5 1.5H13A1.5 1.5 0 0 1 14.5 5.5v6A1.5 1.5 0 0 1 13 13H3A1.5 1.5 0 0 1 1.5 11.5V4z" />
          <path d="M8 6.5v4M6 8.5h4" />
        </svg>
      </span>
      <span class="icon-btn" v-if="treeState.roots.length" :title="t('tree.refresh')" @click="refresh">
        <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4">
          <path d="M13.5 8a5.5 5.5 0 1 1-1.6-3.9" />
          <path d="M13.6 1.8v3h-3" />
        </svg>
      </span>
      <span
        class="icon-btn"
        :class="{ active: treeState.showHidden }"
        :title="t('tree.showHidden')"
        @click="setShowHidden(!treeState.showHidden)"
      >
        <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3">
          <circle cx="8" cy="3" r="1.2" fill="currentColor" />
          <path d="M2.5 3h4M9.5 3h4" />
          <circle cx="8" cy="8" r="1.2" fill="currentColor" />
          <path d="M2.5 8h4M9.5 8h4" />
          <circle cx="8" cy="13" r="1.2" fill="currentColor" />
          <path d="M2.5 13h4M9.5 13h4" />
        </svg>
      </span>
      <span class="icon-btn" v-if="treeState.roots.length" :title="t('tree.closeFolder')" @click="emit('close-folder')">
        <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4">
          <line x1="3" y1="3" x2="13" y2="13" /><line x1="13" y1="3" x2="3" y2="13" />
        </svg>
      </span>
      </template>
    </div>

    <div class="flex-1 overflow-auto py-1" v-if="treeState.roots.length && !searchQuery.trim()">
      <TreeItem
        v-for="root in treeState.roots"
        :key="root"
        :node="treeState.rootNodes[root]"
        :depth="0"
        :root-color="rootColor(root)"
        :root-tint="rootTint(root)"
        @contextmenu="onContextMenu"
        @close="(node) => closeRoot(node.path)"
      />
    </div>

    <div class="flex-1 overflow-auto search-results" v-else-if="treeState.roots.length">
      <div v-if="searching" class="tree-search-empty">{{ t("tree.searching") }}</div>
      <template v-else-if="searchResults.length">
        <div class="search-results-head">{{ t("tree.results", { n: searchResults.length }) }}</div>
        <div class="search-result-list">
          <template v-for="node in searchResults" :key="node.path">
            <div
              class="search-row"
              :class="{ expanded: expandedDirs.has(node.path) }"
              @click="openSearchResult(node)"
              @contextmenu.prevent="onContextMenu(node, $event)"
            >
              <span class="search-row-icon">
                <svg v-if="node.is_dir" class="search-dir-icon" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round">
                  <path d="M1.5 4A1.5 1.5 0 0 1 3 2.5h3l1.5 1.5H13A1.5 1.5 0 0 1 14.5 5.5v6A1.5 1.5 0 0 1 13 13H3A1.5 1.5 0 0 1 1.5 11.5V4z" />
                </svg>
                <FileDocIcon v-else :size="14" />
              </span>
              <span class="search-row-main">
                <span class="search-row-name">{{ node.name }}</span>
                <span class="search-row-path">{{ dirName(node.path) }}</span>
              </span>
              <svg v-if="node.is_dir" class="search-row-chevron" width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
                <path d="m6 4 4 4-4 4" />
              </svg>
            </div>
            <template v-if="node.is_dir && expandedDirs.has(node.path)">
              <div
                v-for="file in dirFiles[node.path] ?? []"
                :key="file.path"
                class="search-row search-row-child"
                @click="openSearchResult(file)"
                @contextmenu.prevent="onContextMenu(file, $event)"
              >
                <span class="search-row-icon"><FileDocIcon :size="13" /></span>
                <span class="search-row-main">
                  <span class="search-row-name">{{ file.name }}</span>
                  <span class="search-row-path">{{ file.path.slice(node.path.length + 1) }}</span>
                </span>
              </div>
              <div v-if="!(dirFiles[node.path] ?? []).length" class="search-row-child-empty">{{ t("tree.emptyFolder") }}</div>
            </template>
          </template>
        </div>
      </template>
      <div v-else class="tree-search-empty">
        <svg width="28" height="28" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round">
          <circle cx="7" cy="7" r="4.2" />
          <path d="m10.2 10.2 3.2 3.2M5.5 7h3" />
        </svg>
        <span>{{ t("tree.noResults") }}</span>
      </div>
    </div>

    <div v-else class="flex-1 flex flex-col items-center justify-center gap-3 px-4 text-center">
      <svg width="36" height="36" viewBox="0 0 16 16" fill="none" stroke="var(--muted)" stroke-width="1.2">
        <path d="M1.5 4A1.5 1.5 0 0 1 3 2.5h3l1.5 1.5H13A1.5 1.5 0 0 1 14.5 5.5v6A1.5 1.5 0 0 1 13 13H3A1.5 1.5 0 0 1 1.5 11.5V4z" />
      </svg>
      <p class="text-xs text-muted leading-5">
        {{ t("tree.emptyLine1") }}<br />{{ t("tree.emptyLine2") }}
      </p>
      <button class="np-btn primary" @click="pickFolder">{{ t("tree.openFolder") }}</button>
    </div>

    <Teleport to="body">
      <div v-if="menu" class="tree-menu-mask" @click="closeMenu" @contextmenu.prevent="closeMenu"></div>
      <div v-if="menu" class="tree-menu" :style="{ left: menu.x + 'px', top: menu.y + 'px' }">
        <button class="tree-menu-item" @click="beginCreate(false)">
          <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3">
            <path d="M9.5 1.5H4A1.5 1.5 0 0 0 2.5 3v10A1.5 1.5 0 0 0 4 14.5h8A1.5 1.5 0 0 0 13.5 13V5.5l-4-4z" />
            <path d="M9.5 1.5v4h4M8 8v4M6 10h4" />
          </svg>
          <span>{{ t("tree.newFile") }}</span>
        </button>
        <button class="tree-menu-item" @click="beginCreate(true)">
          <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3">
            <path d="M1.5 4A1.5 1.5 0 0 1 3 2.5h3l1.5 1.5H13A1.5 1.5 0 0 1 14.5 5.5v6A1.5 1.5 0 0 1 13 13H3A1.5 1.5 0 0 1 1.5 11.5V4z" />
            <path d="M8 6.5v4M6 8.5h4" />
          </svg>
          <span>{{ t("tree.newFolder") }}</span>
        </button>
        <div class="tree-menu-sep"></div>
        <button class="tree-menu-item" @click="beginRename">
          <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3">
            <path d="M2 12.5 3.5 9l7-7 3.5 3.5-7 7L2 12.5z" />
            <path d="M9 4.5l3.5 3.5" />
          </svg>
          <span>{{ t("tree.rename") }}</span>
        </button>
        <button class="tree-menu-item" @click="copyNodePath">
          <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3">
            <rect x="5" y="5" width="9" height="9" rx="1.5" />
            <path d="M11 5V3.5A1.5 1.5 0 0 0 9.5 2H3.5A1.5 1.5 0 0 0 2 3.5v6A1.5 1.5 0 0 0 3.5 11H5" />
          </svg>
          <span>{{ t("tree.copyPath") }}</span>
        </button>
        <button class="tree-menu-item" @click="revealSelected">
          <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3">
            <path d="M1.5 4A1.5 1.5 0 0 1 3 2.5h3l1.5 1.5H13A1.5 1.5 0 0 1 14.5 5.5v6A1.5 1.5 0 0 1 13 13H3A1.5 1.5 0 0 1 1.5 11.5V4z" />
            <circle cx="8" cy="8" r="2" />
          </svg>
          <span>{{ t("tree.reveal") }}</span>
        </button>
        <div class="tree-menu-sep"></div>
        <button class="tree-menu-item danger" @click="deleteSelected">
          <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3">
            <path d="M3 4.5h10M6 4.5V3h4v1.5M4.5 4.5l.6 9h5.8l.6-9M6.5 7v4M9.5 7v4" />
          </svg>
          <span>{{ menu.isDir ? t("tree.deleteFolder") : t("tree.deleteFile") }}</span>
        </button>
        <template v-if="menu.root">
          <div class="tree-menu-sep"></div>
          <button class="tree-menu-item" @click="closeThisRoot">
            <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3">
              <line x1="3" y1="3" x2="13" y2="13" /><line x1="13" y1="3" x2="3" y2="13" />
            </svg>
            <span>{{ t("tree.closeThisFolder") }}</span>
          </button>
        </template>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.sidebar-pane {
  background: var(--sidebar-solid);
}
.tree-search-box {
  position: relative;
  display: flex;
  align-items: center;
  height: 24px;
  background: var(--popup-bg-2);
  border: 1px solid transparent;
  border-radius: 5px;
  transition: border-color 0.15s ease;
}
.tree-search-box:focus-within {
  border-color: var(--accent-edge, var(--border));
}
.tree-search-icon {
  margin-left: 6px;
  color: var(--muted);
  flex-shrink: 0;
  opacity: 0.75;
}
.tree-search-box:focus-within .tree-search-icon { color: var(--accent); }
.tree-search-input {
  flex: 1;
  min-width: 0;
  height: 100%;
  padding: 0 22px 0 5px;
  box-sizing: border-box;
  background: transparent;
  border: none;
  color: var(--text);
  font-size: 11px;
  outline: none;
}
.tree-search-input::placeholder { color: var(--muted); }
.tree-search-clear {
  position: absolute;
  right: 6px;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  color: var(--muted);
  font-size: 14px;
  line-height: 1;
  cursor: pointer;
}
.tree-search-clear:hover { background: var(--hover); color: var(--text); }
.search-results { padding: 0 4px; }
.search-results-head {
  padding: 4px 8px 6px;
  color: var(--muted);
  font-size: 11px;
  letter-spacing: 0.02em;
}
.search-result-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.tree-search-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-height: 120px;
  padding: 16px 10px;
  color: var(--muted);
  font-size: 12px;
  text-align: center;
  opacity: 0.85;
}
.search-row {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 38px;
  padding: 5px 8px;
  box-sizing: border-box;
  border-radius: 8px;
  color: var(--text);
  cursor: pointer;
}
.search-row:hover { background: var(--hover); }
.search-row:active { background: var(--accent-tint, var(--hover)); }
.search-row-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  flex-shrink: 0;
  border: 1px solid var(--border);
  border-radius: 6px;
  background: var(--panel-2);
}
.search-row-main {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.search-row-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
}
.search-row-path {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--muted);
  font-size: 10px;
}
.search-row-icon .search-dir-icon { color: var(--accent); }
.search-row-icon .doc-icon { color: var(--muted); }
.search-row-chevron {
  margin-left: auto;
  color: var(--muted);
  transition: transform 0.15s ease;
}
.search-row.expanded .search-row-chevron { transform: rotate(90deg); }
.search-row-child {
  min-height: 30px;
  padding-left: 24px;
  background: var(--hover);
}
.search-row-child:hover { background: var(--accent-tint, var(--hover)); }
.search-row-child-empty {
  padding: 4px 8px 4px 32px;
  font-size: 11px;
  color: var(--muted);
}
.tree-menu-mask {
  position: fixed;
  inset: 0;
  z-index: 120;
}
.tree-menu {
  position: fixed;
  z-index: 121;
  min-width: 132px;
  padding: 4px;
  background: var(--panel);
  border: 1px solid var(--border);
  border-radius: calc(var(--ui-radius, 6px) + 2px);
  box-shadow: 0 8px 28px rgba(0, 0, 0, 0.28);
}
.tree-menu-item {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  height: 28px;
  padding: 0 8px;
  border: none;
  border-radius: calc(var(--ui-radius, 6px) - 1px);
  background: transparent;
  color: var(--text);
  font-size: 12px;
  text-align: left;
  cursor: pointer;
}
.tree-menu-item:hover {
  background: var(--hover);
}
.tree-menu-item.danger {
  color: var(--danger);
}
.tree-menu-item.danger:hover {
  background: color-mix(in srgb, var(--danger) 14%, transparent);
}
.tree-menu-sep {
  height: 1px;
  margin: 4px 6px;
  background: var(--border);
}
</style>
