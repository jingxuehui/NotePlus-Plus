<script setup lang="ts">
import { computed } from "vue";
import type { FileNode } from "@/commands";
import {
  toggleExpand,
  treeState,
  inlineInput,
  inlineValue,
  startInlineRename,
  commitInlineRename,
  commitInlineCreate,
  cancelInline,
} from "@/stores/filetree";
import { tabsState, activeTab, openPath } from "@/stores/tabs";
import { t } from "@/i18n";
import FileTypeIcon from "./FileTypeIcon.vue";

const props = withDefaults(
  defineProps<{
    node: FileNode;
    depth: number;
    rootColor?: string;
    rootTint?: string;
  }>(),
  { rootColor: "", rootTint: "" }
);
const emit = defineEmits<{
  contextmenu: [node: FileNode, event: MouseEvent];
  close: [node: FileNode];
}>();

const isExpanded = computed(() => treeState.expanded.has(props.node.path));
/** 文件夹图标颜色：跟随所属根文件夹的区分色 */
const iconColor = computed(() => props.rootColor || "currentColor");
const isOpenInTab = computed(() =>
  tabsState.tabs.some((t) => t.path === props.node.path)
);
const isActive = computed(() => activeTab.value?.path === props.node.path);
const isContextSelected = computed(() => treeState.contextPath === props.node.path);
const isRenaming = computed(() => treeState.editingPath === props.node.path);
const isCreatingHere = computed(
  () => props.node.is_dir && treeState.creatingIn === props.node.path
);

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function setInlineInputRef(el: unknown) {
  if (isRenaming.value || isCreatingHere.value) {
    inlineInput.value = (el as HTMLInputElement | null) ?? null;
  }
}

function onClick() {
  if (props.node.is_dir) {
    toggleExpand(props.node);
  } else {
    openPath(props.node.path);
  }
}
</script>

<template>
  <div :style="depth === 0 && rootTint ? { '--ws-tint': rootTint } : undefined">
    <div
      class="tree-row"
      :class="{
        active: isActive,
        opened: isOpenInTab && !isActive,
        'root-row': depth === 0,
        'context-selected': isContextSelected,
      }"
      :style="{
        paddingLeft: depth * 1.125 + 0.75 + 'rem',
        ...(depth === 0 && props.rootColor ? { borderLeft: `3px solid ${props.rootColor}` } : {}),
      }"
      @click="onClick"
      @contextmenu.prevent="emit('contextmenu', node, $event)"
      @keydown.f2.prevent="startInlineRename(node.path, node.name)"
      tabindex="0"
    >
      <span class="chevron" :class="{ expanded: isExpanded }" v-if="node.is_dir">
        <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
          <path d="m6 4 4 4-4 4" />
        </svg>
      </span>
      <span class="icon" v-else></span>
      <!-- 根文件夹：实色填充（展开为开口样式）；子文件夹：线框描边，均沿用所属根的颜色 -->
      <svg
        v-if="node.is_dir && depth === 0"
        class="node-icon icon-root"
        viewBox="0 0 16 16"
        :fill="iconColor"
      >
        <template v-if="isExpanded">
          <path d="M1.5 11.6 3.06 7.3A1.3 1.3 0 0 1 4.28 6.5H15l-1.86 5.1a1.3 1.3 0 0 1-1.22.9H2.63a1.3 1.3 0 0 1-1.13-1.9z" />
          <path d="M1.5 11.5V4A1.5 1.5 0 0 1 3 2.5h3l1.5 1.5H13A1.5 1.5 0 0 1 14.5 5.5v1H4.4a1.3 1.3 0 0 0-1.22.86L1.9 9.9 1.5 11.5z" opacity="0.45" />
        </template>
        <template v-else>
          <path d="M1.5 4A1.5 1.5 0 0 1 3 2.5h3l1.5 1.5H13A1.5 1.5 0 0 1 14.5 5.5v6A1.5 1.5 0 0 1 13 13H3A1.5 1.5 0 0 1 1.5 11.5V4z" />
        </template>
      </svg>
      <svg
        v-else-if="node.is_dir"
        class="node-icon icon-dir"
        viewBox="0 0 16 16"
        fill="none"
        :stroke="iconColor"
        stroke-width="1.4"
      >
        <path d="M1.5 4A1.5 1.5 0 0 1 3 2.5h3l1.5 1.5H13A1.5 1.5 0 0 1 14.5 5.5v6A1.5 1.5 0 0 1 13 13H3A1.5 1.5 0 0 1 1.5 11.5V4z" />
      </svg>
      <FileTypeIcon v-else class="node-icon icon-file" :path="node.path" :name="node.name" :size="14" />
      <input
        v-if="isRenaming"
        :ref="setInlineInputRef"
        v-model="inlineValue"
        class="inline-name-input"
        spellcheck="false"
        @click.stop
        @contextmenu.prevent
        @keydown.enter.prevent="commitInlineRename(node.path)"
        @keydown.esc.prevent="cancelInline"
        @blur="commitInlineRename(node.path)"
      />
      <span v-else class="name" :class="{ 'dir-name': node.is_dir, 'root-name': depth === 0 && !!rootColor }">{{ node.name }}</span>
      <span class="size" v-if="!node.is_dir && node.size != null && node.size < 1024 * 512">
        {{ formatSize(node.size) }}
      </span>
      <span
        v-if="depth === 0 && node.is_dir"
        class="close-root"
        :title="t('tree.closeThisFolder')"
        @click.stop="emit('close', node)"
      >
        <svg width="11" height="11" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4">
          <line x1="3" y1="3" x2="13" y2="13" /><line x1="13" y1="3" x2="3" y2="13" />
        </svg>
      </span>
    </div>
    <div v-if="node.is_dir && isExpanded && (isCreatingHere || (node.children && node.children.length))">
      <div
        v-if="isCreatingHere"
        class="tree-row inline-create-row"
        :style="{ paddingLeft: (depth + 1) * 1.125 + 0.75 + 'rem' }"
      >
        <span class="icon"></span>
        <svg
          v-if="treeState.creatingIsDir"
          class="node-icon"
          width="13"
          height="13"
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          stroke-width="1.3"
        >
          <path d="M1.5 4A1.5 1.5 0 0 1 3 2.5h3l1.5 1.5H13A1.5 1.5 0 0 1 14.5 5.5v6A1.5 1.5 0 0 1 13 13H3A1.5 1.5 0 0 1 1.5 11.5V4z" />
        </svg>
        <FileTypeIcon v-else class="node-icon" :path="''" :name="inlineValue || 'new'" :size="13" />
        <input
          :ref="setInlineInputRef"
          v-model="inlineValue"
          class="inline-name-input"
          spellcheck="false"
          @click.stop
          @contextmenu.prevent
          @keydown.enter.prevent="commitInlineCreate(node.path)"
          @keydown.esc.prevent="cancelInline"
          @blur="commitInlineCreate(node.path)"
        />
      </div>
      <TreeItem
        v-for="child in node.children"
        :key="child.path"
        :node="child"
        :depth="depth + 1"
        :root-color="rootColor"
        :root-tint="rootTint"
        @contextmenu="(n, e) => emit('contextmenu', n, e)"
        @close="(n) => emit('close', n)"
      />
    </div>
    <div
      v-else-if="node.is_dir && isExpanded && !isCreatingHere && (!node.children || node.children.length === 0)"
      class="empty-dir text-muted"
      :style="{ paddingLeft: (depth + 1) * 1.125 + 1.875 + 'rem' }"
    >
      {{ t("tree.emptyFolder") }}
    </div>
  </div>
</template>

<style scoped>
/* 全部尺寸使用 rem，随设置中的界面缩放联动（1rem = 16px × zoom） */
.tree-row {
  display: flex;
  align-items: center;
  gap: 0.45rem;
  height: 1.75rem;
  padding-right: 0.625rem;
  cursor: pointer;
  color: var(--text);
  font-size: 0.8rem;
  white-space: nowrap;
  overflow: hidden;
  transition: background 0.1s;
}
.tree-row:hover {
  background: var(--hover);
}
.root-name {
  font-weight: 600;
}
/* 文件夹名称统一加粗，文件保持常规字重 */
.dir-name {
  font-weight: 600;
}
.tree-row.active {
  background: color-mix(in srgb, var(--accent) 18%, transparent);
}
.tree-row.opened .name {
  color: var(--accent);
}
/* 右键菜单弹出期间保持选中态，避免鼠标移向菜单后高亮消失 */
.tree-row.context-selected {
  background: var(--hover);
  box-shadow: inset 0 0 0 1px var(--border);
}
.chevron {
  display: inline-flex;
  width: 0.8rem;
  flex-shrink: 0;
  transition: transform 0.15s;
  color: var(--muted);
}
.chevron svg {
  width: 0.75rem;
  height: 0.75rem;
}
.chevron.expanded {
  transform: rotate(90deg);
}
.icon {
  width: 0.75rem;
  flex-shrink: 0;
}
.node-icon {
  flex-shrink: 0;
}
/* 图标尺寸：根文件夹 1rem、子文件夹/文件 0.875rem（覆盖 SVG 属性与内联样式） */
.node-icon.icon-root {
  width: 1rem;
  height: 1rem;
}
.node-icon.icon-dir {
  width: 0.875rem;
  height: 0.875rem;
}
.node-icon.icon-file {
  width: 0.875rem !important;
  height: 0.875rem !important;
}
.name {
  overflow: hidden;
  text-overflow: ellipsis;
}
.size {
  margin-left: auto;
  font-size: 0.65rem;
  color: var(--muted);
  opacity: 0.7;
}
.inline-name-input {
  flex: 1;
  min-width: 0;
  height: 1.25rem;
  padding: 0 0.25rem;
  background: var(--panel);
  border: 1px solid var(--accent);
  border-radius: calc(var(--ui-radius, 6px) - 2px);
  color: var(--text);
  font-size: 0.8rem;
  outline: none;
}
.inline-create-row .icon {
  width: 0.75rem;
  flex-shrink: 0;
}
.tree-row:focus {
  outline: none;
}
.empty-dir {
  font-size: 0.7rem;
  height: 1.4rem;
  display: flex;
  align-items: center;
}
.close-root {
  display: none;
  margin-left: auto;
  padding: 2px;
  border-radius: calc(var(--ui-radius, 6px) - 2px);
  color: var(--muted);
}
.tree-row:hover .close-root {
  display: inline-flex;
}
.close-root:hover {
  background: var(--hover);
  color: var(--text);
}
</style>
