export interface PaletteCommand {
  id: string;
  title: string;
  group: string;
  shortcut?: string;
  /** 非组合键（如「拖拽」）的按键列文字，为 i18n 键；提供时优先于 shortcut 显示 */
  keyLabel?: string;
  /** 额外搜索关键词（别名），便于中英文模糊匹配 */
  keywords?: string;
  /** 菜单项勾选状态（自动换行 / 缩进参考线等开关） */
  checked?: () => boolean;
  /** 菜单中在该项之前插入分隔线 */
  separatorBefore?: boolean;
  /** 仅用于标题栏菜单，不出现在命令面板中 */
  hideInPalette?: boolean;
  run: () => void | Promise<void>;
}

/** App 启动时注册，命令面板读取 */
export const paletteCommands: PaletteCommand[] = [];

export function registerCommands(commands: PaletteCommand[]) {
  paletteCommands.splice(0, paletteCommands.length, ...commands);
}
