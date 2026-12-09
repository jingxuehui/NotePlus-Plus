import { redo as cmRedo, undo as cmUndo, toggleComment } from "@codemirror/commands";
import { readText, writeText } from "@tauri-apps/plugin-clipboard-manager";
import { viewRef } from "./view";

/** 编辑器常用操作：标题栏菜单、命令面板、右键菜单共用同一套实现 */

export function editorUndo() {
  const view = viewRef.current;
  if (!view) return;
  cmUndo(view);
  view.focus();
}

export function editorRedo() {
  const view = viewRef.current;
  if (!view) return;
  cmRedo(view);
  view.focus();
}

export async function editorCut() {
  const view = viewRef.current;
  if (!view) return;
  const sel = view.state.selection.main;
  if (!sel.empty) {
    await writeText(view.state.sliceDoc(sel.from, sel.to));
    view.dispatch({ changes: { from: sel.from, to: sel.to, insert: "" } });
  }
  view.focus();
}

export async function editorCopy() {
  const view = viewRef.current;
  if (!view) return;
  const sel = view.state.selection.main;
  if (!sel.empty) await writeText(view.state.sliceDoc(sel.from, sel.to));
  view.focus();
}

export async function editorPaste() {
  const view = viewRef.current;
  if (!view) return;
  const text = await readText();
  const sel = view.state.selection.main;
  view.dispatch({ changes: { from: sel.from, to: sel.to, insert: text } });
  view.focus();
}

export function editorSelectAll() {
  const view = viewRef.current;
  if (!view) return;
  view.dispatch({ selection: { anchor: 0, head: view.state.doc.length } });
  view.focus();
}

export function editorToggleComment() {
  const view = viewRef.current;
  if (!view) return;
  toggleComment(view);
  view.focus();
}
