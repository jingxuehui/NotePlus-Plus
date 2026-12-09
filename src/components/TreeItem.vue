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
import FileDocIcon from "./FileDocIcon.vue";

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
/** 名称中间截断：头部可压缩并省略，尾部固定，视觉上形成“前段…后段” */
const nameParts = computed(() => {
  const n = props.node.name;
  if (n.length <= 10) return { head: n, tail: "" };
  const cut = n.length - Math.min(6, Math.floor(n.length * 0.35));
  return { head: n.slice(0, cut), tail: n.slice(cut) };
});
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
      :style="{ paddingLeft: depth * 0.875 + 0.55 + 'rem' }"
      @click="onClick"
      @contextmenu.prevent="emit('contextmenu', node, $event)"
      @keydown.f2.prevent="startInlineRename(node.path, node.name)"
      tabindex="0"
    >
      <!-- 根文件夹左侧色条：3×16、圆角 1.5、垂直居中，颜色与文件夹图标一致 -->
      <span v-if="depth === 0" class="root-accent" :style="{ background: rootColor }"></span>
      <span class="chevron" :class="{ expanded: isExpanded }" v-if="node.is_dir">
        <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
          <path d="m6 4 4 4-4 4" />
        </svg>
      </span>
      <span class="icon" v-else></span>
      <!-- 根文件夹：实心填充；子文件夹：轮廓描边取强调色；文件：灰色文档轮廓 -->
      <svg
        v-if="node.is_dir && depth === 0"
        class="node-icon icon-root"
        viewBox="0 0 16 16"
        :fill="rootColor"
      >
        <path d="M1.5 4A1.5 1.5 0 0 1 3 2.5h3l1.5 1.5H13A1.5 1.5 0 0 1 14.5 5.5v6A1.5 1.5 0 0 1 13 13H3A1.5 1.5 0 0 1 1.5 11.5V4z" />
      </svg>
      <svg
        v-else-if="node.is_dir"
        class="node-icon icon-dir"
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        stroke-width="1.4"
      >
        <path d="M1.5 4A1.5 1.5 0 0 1 3 2.5h3l1.5 1.5H13A1.5 1.5 0 0 1 14.5 5.5v6A1.5 1.5 0 0 1 13 13H3A1.5 1.5 0 0 1 1.5 11.5V4z" />
      </svg>
      <FileDocIcon v-else class="node-icon icon-file" :size="14" />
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
      <span v-else class="name" :class="{ 'root-name': depth === 0 && !!rootColor }">
        <span class="name-head">{{ nameParts.head }}</span><span v-if="nameParts.tail" class="name-tail">{{ nameParts.tail }}</span>
      </span>
      <span class="size" v-if="!node.is_dir && node.size != null">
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
        <FileDocIcon v-else class="node-icon" :size="13" />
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
  position: relative;
  display: flex;
  align-items: center;
  gap: 0.4rem;
  /* 参考实现行高 26pt、每级缩进 14pt */
  height: 1.625rem;
  padding-right: 0.55rem;
  cursor: pointer;
  color: var(--text);
  font-size: 0.75rem;
  white-space: nowrap;
  overflow: hidden;
  transition: background 0.1s;
}
.tree-row:hover {
  background: var(--hover);
}
/* 根文件夹名：12.5pt semibold；子文件夹与文件为 12pt 常规 */
.root-name {
  font-weight: 600;
  font-size: 0.78rem;
}
/* 根文件夹左侧色条：x=1、宽 3、高 16、圆角 1.5、垂直居中 */
.root-accent {
  position: absolute;
  left: 1px;
  top: 50%;
  width: 3px;
  height: 16px;
  border-radius: 1.5px;
  transform: translateY(-50%);
  pointer-events: none;
}
/* 选中行：内缩圆角底色 + 强调色描边（参考实现 inset 6/2、圆角 5、1px 描边） */
.tree-row.active::after {
  content: "";
  position: absolute;
  inset: 2px 6px;
  border-radius: 5px;
  background: var(--accent-tint);
  box-shadow: inset 0 0 0 1px var(--accent-edge, var(--accent));
  pointer-events: none;
}
.tree-row.active > * {
  position: relative;
  z-index: 1;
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
  /* 子文件夹轮廓沿用强调色 */
  color: var(--accent);
}
.node-icon.icon-file {
  width: 0.875rem !important;
  height: 0.875rem !important;
  color: var(--muted);
}
/* 名称中间截断：头部可压缩并省略，尾部固定 */
.name {
  display: flex;
  min-width: 0;
  overflow: hidden;
}
.name-head {
  flex: 0 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.name-tail {
  flex: 0 0 auto;
  white-space: nowrap;
}
.size {
  margin-left: auto;
  padding-left: 0.35rem;
  font-size: 0.655rem;
  color: var(--muted);
  opacity: 0.75;
  flex-shrink: 0;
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
