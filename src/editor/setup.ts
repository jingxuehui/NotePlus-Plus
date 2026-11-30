import {
  EditorView,
  keymap,
  lineNumbers,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  dropCursor,
  rectangularSelection,
  crosshairCursor,
  highlightTrailingWhitespace,
  drawSelection,
} from "@codemirror/view";
import { EditorState, Compartment, Extension } from "@codemirror/state";
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
  toggleComment,
} from "@codemirror/commands";
import {
  bracketMatching,
  foldGutter,
  foldKeymap,
  indentOnInput,
  indentUnit,
  foldedRanges,
} from "@codemirror/language";
import {
  addCursorAbove,
  addCursorBelow,
  altClickAddCursor,
  selectLineToEOL,
} from "./selection";
import {
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
  completionKeymap,
} from "@codemirror/autocomplete";
import { lintKeymap } from "@codemirror/lint";
import type { CursorInfo } from "@/types";
import { darkTheme, lightTheme } from "./themes";
import { matchHighlight } from "./matchHighlight";
import { indentGuides } from "./indentGuides";
import type { ThemeMode } from "@/stores/settings";
import { loadLanguageFor, loadLanguageByKey } from "./language";

export interface EditorHooks {
  getTheme: () => ThemeMode;
  getFontSize: () => number;
  getWordWrap: () => boolean;
  getIndentGuides: () => boolean;
  onDocChanged: () => void;
  onCursor: (info: CursorInfo) => void;
}

const wrapComp = new Compartment();
const guidesComp = new Compartment();
const appearanceComp = new Compartment();
const languageComp = new Compartment();

export function buildExtensions(hooks: EditorHooks): Extension[] {
  return [
    // 语言由 compartment 管理：语法包异步加载完成后再注入
    languageComp.of([]),
    lineNumbers(),
    highlightActiveLineGutter(),
    highlightSpecialChars(),
    history(),
    foldGutter(),
    drawSelection(),
    dropCursor(),
    EditorState.allowMultipleSelections.of(true),
    indentOnInput(),
    indentUnit.of("    "),
    bracketMatching(),
    closeBrackets(),
    autocompletion(),
    rectangularSelection(),
    crosshairCursor(),
    altClickAddCursor,
    selectLineToEOL,
    highlightActiveLine(),
    highlightTrailingWhitespace(),
    // 自绘匹配高亮：不依赖内置查找面板，关闭查找窗口后仍然保持
    matchHighlight,
    keymap.of([
      { key: "Mod-/", run: toggleComment },
      // 多光标：⌘/Ctrl+Alt+↑↓ 在上下行添加光标
      { key: "Mod-Alt-ArrowUp", run: addCursorAbove },
      { key: "Mod-Alt-ArrowDown", run: addCursorBelow },
      // 查找快捷键（⌘F / F3）统一由 App 层处理，编辑器不注册，避免弹出内置面板
      ...closeBracketsKeymap,
      ...defaultKeymap,
      ...historyKeymap,
      ...foldKeymap,
      ...completionKeymap,
      ...lintKeymap,
      indentWithTab,
    ]),
    EditorView.updateListener.of((update) => {
      if (update.docChanged) hooks.onDocChanged();
      if (update.docChanged || update.selectionSet || update.focusChanged) {
        const state = update.state;
        const head = state.selection.main.head;
        const line = state.doc.lineAt(head);
        let folded = 0;
        const fit = foldedRanges(state).iter();
        while (fit.value) {
          folded++;
          fit.next();
        }
        hooks.onCursor({
          line: line.number,
          col: head - line.from + 1,
          selected: Math.abs(state.selection.main.to - state.selection.main.from),
          lines: state.doc.lines,
          chars: state.doc.length,
          cursors: state.selection.ranges.length,
          folded,
        });
      }
    }),
    wrapComp.of(hooks.getWordWrap() ? EditorView.lineWrapping : []),
    guidesComp.of(hooks.getIndentGuides() ? indentGuides : []),
    appearanceComp.of([
      hooks.getTheme() === "dark" ? darkTheme() : lightTheme(),
      EditorView.theme({ "&": { fontSize: `${hooks.getFontSize()}px` } }),
    ]),
  ];
}

/** 切换换行 / 主题 / 字号时重新配置视图外观 */
export function reconfigureAppearance(view: EditorView, hooks: EditorHooks) {
  view.dispatch({
    effects: [
      wrapComp.reconfigure(hooks.getWordWrap() ? EditorView.lineWrapping : []),
      guidesComp.reconfigure(hooks.getIndentGuides() ? indentGuides : []),
      appearanceComp.reconfigure([
        hooks.getTheme() === "dark" ? darkTheme() : lightTheme(),
        EditorView.theme({ "&": { fontSize: `${hooks.getFontSize()}px` } }),
      ]),
    ],
  });
}

/** 为某个标签页创建 EditorState（语法包随后由 updateLanguageForPath 异步注入） */
export function createStateForFile(_path: string | null, content: string, hooks: EditorHooks): EditorState {
  return EditorState.create({
    doc: content,
    extensions: buildExtensions(hooks),
  });
}

const languageSeq = new WeakMap<EditorView, number>();

/** 按文件路径异步切换语法高亮；同一视图上仅最后一次请求生效，避免快速切换标签时乱序 */
export async function updateLanguageForPath(view: EditorView, path: string | null): Promise<void> {
  const seq = (languageSeq.get(view) ?? 0) + 1;
  languageSeq.set(view, seq);
  const lang = path ? await loadLanguageFor(path) : null;
  if (languageSeq.get(view) !== seq) return;
  try {
    view.dispatch({ effects: languageComp.reconfigure(lang ?? []) });
  } catch {
    // 视图可能已销毁
  }
}

/** 按语言 key 异步切换语法高亮（状态栏手动选择的语言，优先于路径推断） */
export async function updateLanguageOverride(view: EditorView, key: string | null): Promise<void> {
  const seq = (languageSeq.get(view) ?? 0) + 1;
  languageSeq.set(view, seq);
  const lang = key ? await loadLanguageByKey(key) : null;
  if (languageSeq.get(view) !== seq) return;
  try {
    view.dispatch({ effects: languageComp.reconfigure(lang ?? []) });
  } catch {
    // 视图可能已销毁
  }
}
