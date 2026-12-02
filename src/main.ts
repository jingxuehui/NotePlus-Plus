import { createApp } from "vue";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import "./style.css";
import App from "./App.vue";

createApp(App).mount("#app");

// 启动页已随首帧渲染；等真正绘制到屏幕后再显示窗口，避免 WebView2 冷启动空白期
// （macOS 窗口默认可见，show() 为无害调用；Windows 由 tauri.windows.conf.json 设 visible:false）
requestAnimationFrame(() => {
  void getCurrentWebviewWindow().show();
});

/** 启动页至少完整展示 0.4 秒，避免会话恢复太快导致动画一闪而过 */
const BOOT_MIN_MS = 2400;
const bootStartedAt = Date.now();
let bootDismissed = false;

window.__dismissBootSplash = () => {
  const boot = document.getElementById("boot-splash");
  if (!boot || bootDismissed) return;
  bootDismissed = true;
  const wait = Math.max(0, BOOT_MIN_MS - (Date.now() - bootStartedAt));
  window.setTimeout(() => {
    boot.classList.add("leaving");
    window.setTimeout(() => boot.remove(), 300);
  }, wait);
};
