/// <reference types="vite/client" />

/** 由 vite.config.ts 的 define 注入（package.json 版本，运行时会被 Tauri 打包元数据覆盖） */
declare const __APP_VERSION__: string;

/** 冷启动首屏由 index.html 提供，应用初始化完成后调用该函数淡出 */
interface Window {
  __dismissBootSplash?: () => void;
}

declare module "*.vue" {
  import type { DefineComponent } from "vue";
  const component: DefineComponent<{}, {}, any>;
  export default component;
}
