<script setup lang="ts">
/**
 * 资源管理器 / 搜索结果的通用文件图标：
 * 参考实现里文件统一使用 SF Symbol `doc.text`（灰色文档轮廓 + 两行文字），
 * 不按扩展名上彩标；彩色类型徽标只用于标签栏。
 */
withDefaults(defineProps<{ size?: number }>(), { size: 14 });
</script>

<template>
  <svg
    class="doc-icon"
    :width="size"
    :height="size"
    viewBox="0 0 16 16"
    fill="none"
    stroke="currentColor"
    stroke-width="1.3"
    stroke-linecap="round"
    stroke-linejoin="round"
  >
    <path d="M9.4 1.6H4.6A1.6 1.6 0 0 0 3 3.2v9.6a1.6 1.6 0 0 0 1.6 1.6h6.8a1.6 1.6 0 0 0 1.6-1.6V5.2z" />
    <path d="M9.4 1.6v3.6H13" />
    <line x1="5.4" y1="8.2" x2="10.6" y2="8.2" />
    <line x1="5.4" y1="10.7" x2="10.6" y2="10.7" />
  </svg>
</template>

<style scoped>
.doc-icon {
  flex-shrink: 0;
}
</style>
