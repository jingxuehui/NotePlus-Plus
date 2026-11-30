import { activeTab } from "@/stores/tabs";
import { viewRef } from "./view";

const PRINT_ID = "noteplus-print-area";

/** 打印当前文档：把纯文本放进打印专用节点，避免把整个编辑器 UI 打进去 */
export function printDocument() {
  const view = viewRef.current;
  const name = activeTab.value?.name ?? "NotePlus+";
  const text = view?.state.doc.toString() ?? "";

  let area = document.getElementById(PRINT_ID);
  if (!area) {
    area = document.createElement("div");
    area.id = PRINT_ID;
    document.body.appendChild(area);
  }
  area.replaceChildren();
  const title = document.createElement("div");
  title.className = "print-title";
  title.textContent = name;
  const body = document.createElement("pre");
  body.className = "print-body";
  body.textContent = text;
  area.append(title, body);

  const cleanup = () => {
    area?.remove();
    window.removeEventListener("afterprint", cleanup);
  };
  window.addEventListener("afterprint", cleanup);
  requestAnimationFrame(() => window.print());
}
