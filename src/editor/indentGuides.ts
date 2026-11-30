import { Range, RangeSet } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, ViewUpdate } from "@codemirror/view";

/**
 * 缩进参考线：按 4 列一档，在每行的缩进区域绘制竖向引导线。
 * 仅在可见范围内计算，滚动/编辑时增量更新。
 */
function buildDecorations(view: EditorView): RangeSet<Decoration> {
  const ranges: Range<Decoration>[] = [];
  for (const { from, to } of view.visibleRanges) {
    let pos = from;
    while (pos <= to) {
      const line = view.state.doc.lineAt(pos);
      let cols = 0;
      for (const ch of line.text) {
        if (ch === " ") cols++;
        else if (ch === "\t") cols += 4;
        else break;
      }
      const level = Math.floor(cols / 4);
      if (level > 0 && line.text.trim()) {
        ranges.push(
          Decoration.line({
            class: "cm-indent-line",
            attributes: { style: `--indent-columns:${level}` },
          }).range(line.from)
        );
      }
      pos = line.to + 1;
      if (pos > view.state.doc.length) break;
    }
  }
  return Decoration.set(ranges, true);
}

export const indentGuides = ViewPlugin.fromClass(
  class {
    decorations: RangeSet<Decoration>;

    constructor(view: EditorView) {
      this.decorations = buildDecorations(view);
    }

    update(update: ViewUpdate) {
      if (
        update.docChanged ||
        update.viewportChanged ||
        update.transactions.some((tr) => tr.reconfigured)
      ) {
        this.decorations = buildDecorations(update.view);
      }
    }
  },
  { decorations: (value) => value.decorations }
);
