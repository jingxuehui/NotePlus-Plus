import { nextTick, reactive, ref } from "vue";
import {
  readDirTree,
  createFile,
  createDir,
  deletePath,
  renamePath,
  type FileNode,
} from "@/commands";
import { baseName, dirName, normalizePath, joinPath } from "@/utils/path";
import { openPath, retargetRenamedPath } from "./tabs";
import { notify } from "./toast";
import { t } from "@/i18n";

interface TreeState {
  /** 侧边栏打开的多个根文件夹 */
  roots: string[];
  rootNodes: Record<string, FileNode>;
  expanded: Set<string>;
  showHidden: boolean;
  loading: boolean;
  /** 当前右键选中的节点路径：菜单弹出后仍保持该行高亮 */
  contextPath: string | null;
  /** 行内重命名：目标节点路径 */
  editingPath: string | null;
  /** 行内新建：父目录路径；null 表示未在新建 */
  creatingIn: string | null;
  /** 行内新建的类型 */
  creatingIsDir: boolean;
}

export const treeState = reactive<TreeState>({
  roots: [],
  rootNodes: {},
  expanded: new Set<string>(),
  showHidden: false,
  loading: false,
  contextPath: null,
  editingPath: null,
  creatingIn: null,
  creatingIsDir: false,
});

/** 行内输入框的当前文本与DOM引用（由 TreeItem 注册） */
export const inlineInput = ref<HTMLInputElement | null>(null);
export const inlineValue = ref("");

export function startInlineRename(path: string, name: string): void {
  treeState.creatingIn = null;
  treeState.editingPath = path;
  inlineValue.value = name;
  void nextTick(() => {
    inlineInput.value?.focus();
    inlineInput.value?.select();
  });
}

export function startInlineCreate(parentPath: string, isDir: boolean): void {
  treeState.editingPath = null;
  treeState.creatingIn = parentPath;
  treeState.creatingIsDir = isDir;
  inlineValue.value = "";
  treeState.expanded.add(parentPath);
  void nextTick(() => inlineInput.value?.focus());
}

export function cancelInline(): void {
  treeState.editingPath = null;
  treeState.creatingIn = null;
}

function validName(name: string): boolean {
  if (!name) {
    notify(t("tree.nameRequired"), true);
    return false;
  }
  if (/[\\/]/.test(name)) {
    notify(t("tree.nameInvalid"), true);
    return false;
  }
  return true;
}

/** 提交行内重命名：后端改名 + 标签路径同步 + 树刷新 */
export async function commitInlineRename(oldPath: string): Promise<void> {
  const name = inlineValue.value.trim();
  if (!validName(name)) return;
  const current = treeState.editingPath;
  cancelInline();
  if (current !== oldPath) return;
  // 名称未变：直接结束编辑，不调用后端（否则 Rust 端会把自身判为「已存在」）
  if (name === baseName(oldPath)) return;
  try {
    const { oldPath: from, newPath } = await renameEntry(oldPath, name);
    retargetRenamedPath(from, newPath);
  } catch (e) {
    notify(typeof e === "string" ? e : String(e), true);
  }
}

/** 提交行内新建：创建后刷新父目录，文件则自动打开 */
export async function commitInlineCreate(parentPath: string): Promise<void> {
  // Esc 取消后输入框卸载会触发 blur，此时状态已清空，不能误创建
  if (treeState.creatingIn !== parentPath) return;
  const name = inlineValue.value.trim();
  if (!validName(name)) return;
  const isDir = treeState.creatingIsDir;
  cancelInline();
  try {
    const path = await createIn(parentPath, name, isDir);
    if (!isDir) await openPath(path);
  } catch (e) {
    notify(typeof e === "string" ? e : String(e), true);
  }
}

/** 加载（或刷新）一个根文件夹；重复打开同一路径不会重复添加 */
export async function loadRoot(path: string): Promise<void> {
  treeState.loading = true;
  try {
    const node = await readDirTree(path, 2, treeState.showHidden);
    if (!treeState.roots.some((r) => normalizePath(r) === normalizePath(path))) {
      treeState.roots.push(path);
    }
    treeState.rootNodes[path] = node;
    treeState.expanded.add(path);
    // 默认展开一级子目录
    for (const child of node.children ?? []) {
      if (child.is_dir) treeState.expanded.add(child.path);
    }
  } finally {
    treeState.loading = false;
  }
}

/** 关闭单个根文件夹，并清理其下的展开状态 */
export function removeRoot(path: string): void {
  const idx = treeState.roots.findIndex((r) => normalizePath(r) === normalizePath(path));
  if (idx < 0) return;
  const real = treeState.roots[idx];
  treeState.roots.splice(idx, 1);
  delete treeState.rootNodes[real];
  const prefix = `${normalizePath(real)}/`;
  for (const p of [...treeState.expanded]) {
    const n = normalizePath(p);
    if (n === normalizePath(real) || n.startsWith(prefix)) treeState.expanded.delete(p);
  }
}

/** 关闭全部根文件夹 */
export function closeAllRoots(): void {
  treeState.roots = [];
  treeState.rootNodes = {};
  treeState.expanded.clear();
}

export async function refresh(): Promise<void> {
  for (const root of [...treeState.roots]) {
    try {
      await loadRoot(root);
    } catch {
      // 单个文件夹失效不影响其它根
    }
  }
}

export async function toggleExpand(node: FileNode): Promise<void> {
  if (!node.is_dir) return;
  const p = node.path;
  if (treeState.expanded.has(p)) {
    treeState.expanded.delete(p);
    return;
  }
  // 懒加载子节点
  if (!node.children || node.children.length === 0) {
    try {
      const fresh = await readDirTree(p, 1, treeState.showHidden);
      node.children = fresh.children ?? [];
    } catch {
      node.children = [];
    }
  }
  treeState.expanded.add(p);
}

export function setShowHidden(v: boolean) {
  treeState.showHidden = v;
  refresh().catch(() => undefined);
}

function findNode(nodes: FileNode[], path: string): FileNode | null {
  for (const n of nodes) {
    if (normalizePath(n.path) === normalizePath(path)) return n;
    if (n.children) {
      const found = findNode(n.children, path);
      if (found) return found;
    }
  }
  return null;
}

/** 新建文件或文件夹，刷新父目录并返回完整路径 */
export async function createIn(
  parentPath: string,
  name: string,
  isDir: boolean
): Promise<string> {
  let trimmed = name.trim();
  if (!trimmed) throw new Error("名称不能为空");
  if (/[\\/]/.test(trimmed)) throw new Error("名称不能包含路径分隔符");
  // 新建文件未带扩展名时默认补 .txt；文件夹保持原名
  if (!isDir && !/\.[^./\\]+$/.test(trimmed)) trimmed += ".txt";
  const path = joinPath(parentPath, trimmed);
  if (isDir) await createDir(path);
  else await createFile(path);

  // 只刷新父节点的子节点，避免整棵树重读
  const parent = findNode(Object.values(treeState.rootNodes), parentPath);
  if (parent) {
    try {
      const fresh = await readDirTree(parentPath, 1, treeState.showHidden);
      parent.children = fresh.children ?? [];
    } catch {
      // 创建已成功，刷新失败不影响结果
    }
  }
  treeState.expanded.add(parentPath);
  return path;
}

/** 重命名文件或文件夹：返回新旧完整路径，刷新树并迁移展开状态 */
export async function renameEntry(
  path: string,
  newName: string
): Promise<{ oldPath: string; newPath: string }> {
  const newPath = await renamePath(path, newName);

  // 根节点改名：更新 roots / rootNodes 的 key，子节点路径也整体替换前缀
  const rootIdx = treeState.roots.findIndex((r) => normalizePath(r) === normalizePath(path));
  if (rootIdx >= 0) {
    const oldRoot = treeState.roots[rootIdx];
    const node = treeState.rootNodes[oldRoot];
    treeState.roots.splice(rootIdx, 1, newPath);
    delete treeState.rootNodes[oldRoot];
    if (node) {
      const rewrite = (n: FileNode): FileNode => ({
        ...n,
        path: `${newPath}${n.path.slice(oldRoot.length)}`,
        children: n.children?.map(rewrite) ?? null,
      });
      treeState.rootNodes[newPath] = rewrite(node);
    }
    const prefix = `${normalizePath(oldRoot)}/`;
    for (const p of [...treeState.expanded]) {
      const n = normalizePath(p);
      if (n === normalizePath(oldRoot)) treeState.expanded.delete(p);
      else if (n.startsWith(prefix)) {
        treeState.expanded.delete(p);
        treeState.expanded.add(`${newPath}${p.slice(oldRoot.length)}`);
      }
    }
    await loadRoot(newPath);
    return { oldPath: oldRoot, newPath };
  }

  // 非根节点：刷新父目录
  const parentPath = dirName(path);
  const parent = findNode(Object.values(treeState.rootNodes), parentPath);
  if (parent) {
    try {
      const fresh = await readDirTree(parentPath, 1, treeState.showHidden);
      parent.children = fresh.children ?? [];
    } catch {
      // 重命名已成功，刷新失败不影响结果
    }
  }
  return { oldPath: path, newPath };
}

/** 删除文件或文件夹，刷新父目录并清理展开状态 */
export async function deleteEntry(
  path: string,
  isDir: boolean
): Promise<string[]> {
  await deletePath(path, isDir);

  // 被删路径及其子路径不再需要展开
  const prefix = `${normalizePath(path)}/`;
  for (const p of [...treeState.expanded]) {
    const n = normalizePath(p);
    if (n === normalizePath(path) || n.startsWith(prefix)) treeState.expanded.delete(p);
  }

  // 删除根文件夹本身：直接从侧边栏移除
  if (treeState.roots.some((r) => normalizePath(r) === normalizePath(path))) {
    removeRoot(path);
  }

  // 刷新父目录子节点（根目录已被移除时无需刷新）
  const parentPath = dirName(path);
  if (parentPath !== path) {
    const parent = findNode(Object.values(treeState.rootNodes), parentPath);
    if (parent) {
      try {
        const fresh = await readDirTree(parentPath, 1, treeState.showHidden);
        parent.children = fresh.children ?? [];
      } catch {
        // 删除已成功，刷新失败不影响结果
      }
    }
  }

  // 返回被删除的文件路径，供调用方关闭相关标签：
  // 删除文件只包含自身，删除文件夹则包含该目录下所有路径（按前缀匹配交给调用方）
  return [path];
}
