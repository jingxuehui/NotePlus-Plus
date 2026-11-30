import { createApp } from "vue";
import "./style.css";
import App from "./App.vue";

createApp(App).mount("#app");

/** 会话恢复完成后由 App 调用，淡出并移除 HTML 首屏启动画面 */
window.__dismissBootSplash = () => {
  const boot = document.getElementById("boot-splash");
  if (!boot) return;
  boot.classList.add("leaving");
  setTimeout(() => boot.remove(), 400);
};
