<script setup lang="ts">
import { settings, zoomIn, zoomOut } from "@/stores/settings";
import { activeTab } from "@/stores/tabs";
import { t } from "@/i18n";
import { formatDocument } from "@/editor/format";
import { printDocument } from "@/editor/print";
import {
  editorUndo,
  editorRedo,
  editorCut,
  editorCopy,
  editorPaste,
} from "@/editor/actions";
import { openFindWindow, openReplaceWindow } from "@/find/bridge";

function toggleWordWrap() { settings.wordWrap = !settings.wordWrap; }
function toggleIndentGuides() { settings.indentGuides = !settings.indentGuides; }

const emit = defineEmits<{
  new: [];
  open: [];
  "open-folder": [];
  save: [];
  "save-as": [];
  "save-all": [];
}>();

/** 按设置中的拖拽顺序排列菜单按钮 */
function orderOf(key: string): number {
  const i = settings.toolbarOrder.indexOf(key);
  return i < 0 ? 90 : i;
}

</script>

<template>
  <!-- 菜单栏：独立的菜单行，位于标题栏/标签栏之间 -->
  <div class="menu-bar" role="menubar">
    <span v-if="settings.toolbar.newFile" class="icon-btn new-file-btn" :style="{ order: orderOf('newFile') }" :title="t('titlebar.newFile')" role="menuitem" @click="emit('new')">
      <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4">
        <path d="M9 1.5H4a1.5 1.5 0 0 0-1.5 1.5v10A1.5 1.5 0 0 0 4 14.5h8A1.5 1.5 0 0 0 13.5 13V6L9 1.5z" />
        <path d="M9 1.5V6h4.5" />
        <line x1="8" y1="8.5" x2="8" y2="12" /><line x1="6.2" y1="10.2" x2="9.8" y2="10.2" />
      </svg>
    </span>
    <span v-if="settings.toolbar.openFile" class="icon-btn" :style="{ order: orderOf('openFile') }" :title="t('titlebar.openFile')" role="menuitem" @click="emit('open')">
      <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4">
        <path d="M1.5 4.5A1.5 1.5 0 0 1 3 3h3l1.5 1.5H13A1.5 1.5 0 0 1 14.5 6v6A1.5 1.5 0 0 1 13 13.5H3A1.5 1.5 0 0 1 1.5 12v-7.5z" />
      </svg>
    </span>
    <span v-if="settings.toolbar.openFolder" class="icon-btn" :style="{ order: orderOf('openFolder') }" :title="t('titlebar.openFolder')" role="menuitem" @click="emit('open-folder')">
      <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4">
        <path d="M1.5 3.5A1.5 1.5 0 0 1 3 2h3.2l1.3 1.5H13A1.5 1.5 0 0 1 14.5 5v1H4.2a1.5 1.5 0 0 0-1.4 1l-1.3 4V3.5z" />
        <path d="M1.9 12.7 3.4 8.6a1 1 0 0 1 .94-.66h9.66a1 1 0 0 1 .94 1.34l-1.3 3.72a1.4 1.4 0 0 1-1.32.94H3.2a1.4 1.4 0 0 1-1.3-1.3z" />
      </svg>
    </span>
    <span
      v-if="settings.toolbar.save"
      class="icon-btn"
      :class="{ 'sep-before': settings.toolbar.newFile || settings.toolbar.openFile || settings.toolbar.openFolder }"
      :style="{ order: orderOf('save') }"
      :title="t('titlebar.save')"
      role="menuitem"
      @click="emit('save')"
    >
      <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4">
        <path d="M12.5 13.5h-9A1.5 1.5 0 0 1 2 12V4a1.5 1.5 0 0 1 1.5-1.5h7L13.5 5.5V12a1.5 1.5 0 0 1-1 1.4z" />
        <path d="M5 2.5v3h5v-3" /><rect x="5" y="9" width="6" height="4.5" />
      </svg>
    </span>
    <span
      v-if="settings.toolbar.saveAs"
      class="icon-btn"
      :class="{ disabled: !activeTab }"
      :style="{ order: orderOf('saveAs') }"
      :title="t('titlebar.saveAs')"
      role="menuitem"
      @click="emit('save-as')"
    >
      <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round">
        <path d="M10.5 1.5h-6A1.5 1.5 0 0 0 3 3v8a1.5 1.5 0 0 0 1.5 1.5h7A1.5 1.5 0 0 0 13 11V4l-2.5-2.5z" />
        <path d="M5 12.5v2a1 1 0 0 0 1 1h7a1 1 0 0 0 1-1V6" />
        <path d="M8 6.5v3.5M6.25 8.25h3.5" />
      </svg>
    </span>
    <span v-if="settings.toolbar.saveAll" class="icon-btn" :style="{ order: orderOf('saveAll') }" :title="t('titlebar.saveAll')" role="menuitem" @click="emit('save-all')">
      <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4">
        <path d="M10.5 1.5h-6A1.5 1.5 0 0 0 3 3v8a1.5 1.5 0 0 0 1.5 1.5h7A1.5 1.5 0 0 0 13 11V4l-2.5-2.5z" />
        <path d="M5 12.5v2a1 1 0 0 0 1 1h7a1 1 0 0 0 1-1V6" />
      </svg>
    </span>
    <span
      v-if="settings.toolbar.format"
      class="icon-btn"
      :class="{ disabled: !activeTab }"
      :style="{ order: orderOf('format') }"
      :title="t('titlebar.format')"
      role="menuitem"
      @click="activeTab && formatDocument()"
    >
      <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round">
        <path d="M6.2 2.2c-1.5 0-2.1.9-2.1 2.4v1.5c0 1-.5 1.7-1.4 1.9.9.2 1.4.9 1.4 1.9v1.5c0 1.5.6 2.4 2.1 2.4" />
        <path d="M9.8 2.2c1.5 0 2.1.9 2.1 2.4v1.5c0 1 .5 1.7 1.4 1.9-.9.2-1.4.9-1.4 1.9v1.5c0 1.5-.6 2.4-2.1 2.4" />
        <line x1="8" y1="5.4" x2="8" y2="10.6" stroke-dasharray="1 1.6" />
      </svg>
    </span>

    <span
      class="icon-btn sep-before"
      :class="{ disabled: !activeTab }"
      :style="{ order: orderOf('print') }"
      :title="t('palette.cmd.print')"
      role="menuitem"
      @click="activeTab && printDocument()"
    >
      <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round">
        <path d="M4.5 5.5v-3h7v3" /><rect x="2.5" y="5.5" width="11" height="5" rx="1" />
        <path d="M4.5 9h7v4.5h-7z" /><path d="M11 8h.01" />
      </svg>
    </span>
    <span
      class="icon-btn"
      :class="{ disabled: !activeTab }"
      :style="{ order: orderOf('undo') }"
      :title="t('palette.cmd.undo')"
      role="menuitem"
      @click="activeTab && editorUndo()"
    >
      <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round">
        <path d="M3 6h6a3.5 3.5 0 0 1 0 7H6" /><path d="m5.5 3.5-2.5 2.5 2.5 2.5" />
      </svg>
    </span>
    <span
      class="icon-btn"
      :class="{ disabled: !activeTab }"
      :style="{ order: orderOf('redo') }"
      :title="t('palette.cmd.redo')"
      role="menuitem"
      @click="activeTab && editorRedo()"
    >
      <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round">
        <path d="M13 6H7a3.5 3.5 0 0 0 0 7h3" /><path d="m10.5 3.5 2.5 2.5-2.5 2.5" />
      </svg>
    </span>
    <span
      class="icon-btn sep-before"
      :class="{ disabled: !activeTab }"
      :style="{ order: orderOf('cut') }"
      :title="t('palette.cmd.cut')"
      role="menuitem"
      @click="activeTab && editorCut()"
    >
      <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round">
        <circle cx="4" cy="12" r="1.6" /><circle cx="12" cy="12" r="1.6" />
        <path d="M5.2 10.7 12 2.5M10.8 10.7 4 2.5" />
      </svg>
    </span>
    <span
      class="icon-btn"
      :class="{ disabled: !activeTab }"
      :style="{ order: orderOf('copy') }"
      :title="t('palette.cmd.copy')"
      role="menuitem"
      @click="activeTab && editorCopy()"
    >
      <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round">
        <rect x="5.5" y="4.5" width="8" height="9" rx="1" />
        <path d="M10.5 4.5V3a1 1 0 0 0-1-1h-6a1 1 0 0 0-1 1v7a1 1 0 0 0 1 1h1.5" />
      </svg>
    </span>
    <span
      class="icon-btn"
      :class="{ disabled: !activeTab }"
      :style="{ order: orderOf('paste') }"
      :title="t('palette.cmd.paste')"
      role="menuitem"
      @click="activeTab && editorPaste()"
    >
      <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round">
        <rect x="3.5" y="4.5" width="9" height="9" rx="1" />
        <path d="M6 4.5V3a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v1.5" /><path d="M6 8h4M6 10.5h4" />
      </svg>
    </span>
    <span
      class="icon-btn sep-before"
      :class="{ disabled: !activeTab }"
      :style="{ order: orderOf('find') }"
      :title="t('palette.cmd.find')"
      role="menuitem"
      @click="activeTab && openFindWindow()"
    >
      <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round">
        <circle cx="7" cy="7" r="4" /><path d="m10 10 3.5 3.5" />
      </svg>
    </span>
    <span
      class="icon-btn"
      :class="{ disabled: !activeTab }"
      :style="{ order: orderOf('replace') }"
      :title="t('palette.cmd.replace')"
      role="menuitem"
      @click="activeTab && openReplaceWindow()"
    >
      <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round">
        <path d="M2.5 5.5h7M7 3.5l2.5 2L7 7.5" /><path d="M13.5 10.5h-7M9 8.5l-2.5 2 2.5 2" />
      </svg>
    </span>
    <span
      class="icon-btn sep-before"
      :style="{ order: orderOf('zoomIn') }"
      :title="t('palette.cmd.zoomIn')"
      role="menuitem"
      @click="zoomIn"
    >
      <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round">
        <circle cx="7" cy="7" r="4" /><path d="m10 10 3.5 3.5M7 5v4M5 7h4" />
      </svg>
    </span>
    <span
      class="icon-btn"
      :style="{ order: orderOf('zoomOut') }"
      :title="t('palette.cmd.zoomOut')"
      role="menuitem"
      @click="zoomOut"
    >
      <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round">
        <circle cx="7" cy="7" r="4" /><path d="m10 10 3.5 3.5M5 7h4" />
      </svg>
    </span>
    <span
      class="icon-btn"
      :class="{ active: settings.wordWrap }"
      :style="{ order: orderOf('wordWrap') }"
      :title="t('palette.cmd.wordWrap')"
      role="menuitem"
      @click="toggleWordWrap"
    >
      <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round">
        <path d="M2.5 4h11M2.5 8h8.5a2 2 0 0 1 0 4H8" /><path d="m10 10-2 2 2 2" /><path d="M2.5 14h4" />
      </svg>
    </span>
    <span
      class="icon-btn"
      :class="{ active: settings.indentGuides }"
      :style="{ order: orderOf('indentGuides') }"
      :title="t('palette.cmd.indentGuides')"
      role="menuitem"
      @click="toggleIndentGuides"
    >
      <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round">
        <path d="M3 2.5v11M6.5 2.5v11M10 2.5v11" /><path d="M11.5 5H14M11.5 8H14M11.5 11H14" />
      </svg>
    </span>
  </div>
</template>

<style scoped>
.menu-bar {
  display: flex;
  align-items: center;
  gap: 0.5px;
  flex-shrink: 0;
  height: 32px;
  padding: 0 6px 0 8px;
  /* 按钮较多时允许横向滚动，避免窄窗口下把编辑区挤没 */
  overflow-x: auto;
  scrollbar-width: none;
  /* 与标题栏/标签栏同一层 chrome 底色 */
  background: var(--chrome);
  border-bottom: 1px solid var(--border);
  user-select: none;
}
.menu-bar::-webkit-scrollbar { display: none; }
.icon-btn.disabled {
  opacity: 0.35;
  pointer-events: none;
}
/* 新建标签页按钮：描边 + 浅底，让它从一排纯图标里凸显出来 */
.icon-btn.new-file-btn {
  border-radius: 5px;
  background: var(--panel-2);
  box-shadow: inset 0 0 0 1px var(--muted);
}
.icon-btn.new-file-btn:hover {
  box-shadow: inset 0 0 0 1px var(--accent-edge, var(--accent));
  background: var(--accent-tint);
  color: var(--accent);
}
/* 分组分隔线：跟随目标按钮左侧，不参与 order 排序 */
.icon-btn.sep-before {
  position: relative;
}
.icon-btn.sep-before::before {
  content: "";
  position: absolute;
  left: -3px;
  top: 5px;
  bottom: 5px;
  width: 1px;
  background: var(--border);
}
</style>
