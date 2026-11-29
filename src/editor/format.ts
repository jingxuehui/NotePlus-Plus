import type { EditorView } from "@codemirror/view";
import { viewRef } from "@/editor/view";
import { notify } from "@/stores/toast";
import { t } from "@/i18n";
import { activeTab } from "@/stores/tabs";
import { fileExtension } from "@/editor/language";

/** 把格式化结果写回编辑器，保留选区范围并聚焦 */
function applyFormatted(view: EditorView, formatted: string) {
  const sel = view.state.selection.main;
  view.dispatch({
    changes: { from: 0, to: view.state.doc.length, insert: formatted },
    selection: {
      anchor: Math.min(sel.from, formatted.length),
      head: Math.min(sel.to, formatted.length),
    },
  });
  view.focus();
}

function emptyAndBom(text: string): { empty: boolean; bom: string; body: string } {
  if (!text.trim()) {
    notify(t("fmt.empty"), true);
    return { empty: true, bom: "", body: "" };
  }
  const bom = text.startsWith("\uFEFF") ? "\uFEFF" : "";
  return { empty: false, bom, body: bom ? text.slice(1) : text };
}

/** 格式化 JSON：2 空格缩进，保留 BOM 与结尾换行 */
function formatJson(text: string): string | null {
  const { bom, body } = emptyAndBom(text);
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch (e) {
    notify(t("fmt.jsonError", { msg: (e as Error).message }), true);
    return null;
  }
  const trailing = text.endsWith("\n") ? "\n" : "";
  return bom + JSON.stringify(parsed, null, 2) + trailing;
}

/** 把 XML 拆成标签 / 文本 / 注释 / CDATA / 声明 token */
function tokenizeXml(text: string): string[] | null {
  const tokens: string[] = [];
  let i = 0;
  while (i < text.length) {
    const rest = text.slice(i);
    if (rest.startsWith("<!--")) {
      const end = text.indexOf("-->", i + 4);
      if (end < 0) return null;
      tokens.push(text.slice(i, end + 3));
      i = end + 3;
    } else if (rest.startsWith("<![CDATA[")) {
      const end = text.indexOf("]]>", i + 9);
      if (end < 0) return null;
      tokens.push(text.slice(i, end + 3));
      i = end + 3;
    } else if (rest.startsWith("<?")) {
      const end = text.indexOf("?>", i + 2);
      if (end < 0) return null;
      tokens.push(text.slice(i, end + 2));
      i = end + 2;
    } else if (rest.startsWith("<!")) {
      const end = text.indexOf(">", i + 2);
      if (end < 0) return null;
      tokens.push(text.slice(i, end + 1));
      i = end + 1;
    } else if (text[i] === "<") {
      const end = text.indexOf(">", i + 1);
      if (end < 0) return null;
      tokens.push(text.slice(i, end + 1));
      i = end + 1;
    } else {
      const end = text.indexOf("<", i);
      const stop = end < 0 ? text.length : end;
      tokens.push(text.slice(i, stop));
      i = stop;
    }
  }
  return tokens;
}

/** 简易 XML 校验：标签栈匹配（注释 / CDATA / 声明不参与） */
function validateXml(tokens: string[]): boolean {
  const stack: string[] = [];
  for (const tok of tokens) {
    const s = tok.trim();
    if (!s.startsWith("<") || s.startsWith("<!") || s.startsWith("<?")) continue;
    if (s.startsWith("</")) {
      const name = s.slice(2, -1).trim();
      if (stack.pop() !== name) return false;
    } else if (!s.endsWith("/>")) {
      const name = s.slice(1, -1).trim().split(/\s/)[0];
      if (name) stack.push(name);
    }
  }
  return stack.length === 0;
}

/** 格式化 XML：2 空格缩进，简单文本节点与父标签同行 */
function formatXml(text: string): string | null {
  const normalized = text.replace(/\r\n?/g, "\n");
  const { bom, body } = emptyAndBom(normalized);
  const tokens = tokenizeXml(body);
  if (!tokens || !validateXml(tokens)) {
    notify(t("fmt.xmlError"), true);
    return null;
  }

  const trimmed = tokens.map((x) => x.trim()).filter(Boolean);
  const out: string[] = [];
  let depth = 0;
  for (let i = 0; i < trimmed.length; i++) {
    const tok = trimmed[i];
    const isClose = tok.startsWith("</");
    const isDecl = tok.startsWith("<!") || tok.startsWith("<?");
    const isOpen = tok.startsWith("<") && !isClose && !isDecl;

    if (isClose) depth = Math.max(0, depth - 1);
    const indent = "  ".repeat(depth);

    if (isOpen && !tok.endsWith("/>")) {
      const name = tok.slice(1, -1).trim().split(/\s/)[0];
      const next = trimmed[i + 1]?.trim() ?? "";
      const next2 = trimmed[i + 2]?.trim() ?? "";
      // <tag></tag> 保持同行
      if (next.startsWith("</") && next.slice(2, -1).trim() === name) {
        out.push(indent + tok + next);
        i += 1;
        continue;
      }
      // <tag>text</tag> 保持同行
      if (next && !next.startsWith("<") && next2.startsWith("</") && next2.slice(2, -1).trim() === name) {
        out.push(indent + tok + next + next2);
        i += 2;
        continue;
      }
      out.push(indent + tok);
      depth++;
    } else {
      out.push(indent + tok);
    }
  }
  const trailing = normalized.endsWith("\n") ? "\n" : "";
  return bom + out.join("\n") + trailing;
}

/** 根据文件类型 / 内容判断使用 JSON 还是 XML 格式化器；不支持时返回 null */
function pickKind(): "json" | "xml" | null {
  const ext = fileExtension(activeTab.value?.path ?? activeTab.value?.name ?? "").toLowerCase();
  if (["xml", "svg", "xsl", "xslt", "xsd", "dtd", "plist", "config", "csproj", "props", "targets"].includes(ext)) return "xml";
  if (["json", "jsonc", "json5"].includes(ext)) return "json";
  // 其它扩展名：仅在内容明确是 JSON 或 XML 结构时才尝试，否则不报解析错误
  const text = viewRef.current?.state.doc.toString().trim() ?? "";
  if (text.startsWith("{") || text.startsWith("[")) return "json";
  if (text.startsWith("<")) return "xml";
  return null;
}

/** 格式化按钮统一入口：JSON / XML */
export function formatDocument() {
  const view = viewRef.current;
  if (!view) return;
  const text = view.state.doc.toString();
  const { empty } = emptyAndBom(text);
  if (empty) return;

  const kind = pickKind();
  if (!kind) {
    notify(t("fmt.unsupported"), false);
    return;
  }
  const formatted = kind === "xml" ? formatXml(text) : formatJson(text);
  if (formatted === null) return;
  if (formatted === text) {
    notify(t("fmt.already"), false);
    return;
  }
  applyFormatted(view, formatted);
  notify(t("fmt.done", { type: kind.toUpperCase() }), false);
}

/** 兼容旧调用（命令面板 / 快捷键） */
export function formatJsonDocument() {
  formatDocument();
}
