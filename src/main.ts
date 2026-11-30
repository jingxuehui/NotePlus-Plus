import { createApp } from "vue";
import "./style.css";
import App from "./App.vue";

createApp(App).mount("#app");

/** 启动页至少完整展示 2.4 秒，避免会话恢复太快导致动画一闪而过 */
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
    window.setTimeout(() => boot.remove(), 800);
  }, wait);
};
