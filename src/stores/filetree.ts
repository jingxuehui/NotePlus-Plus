import { reactive } from "vue";
import {
  readDirTree,
  createFile,
  createDir,
  deletePath,
  type FileNode,
} from "@/commands";
import { baseName, dirName } from "@/utils/path";

interface TreeState {
  /** 侧边栏打开的多个根文件夹 */
  roots: string[];
  rootNodes: Record<string, FileNode>;
  expanded: Set<string>;
  showHidden: boolean;
  loading: boolean;
  /** 当前右键选中的节点路径：菜单弹出后仍保持该行高亮 */
  contextPath: string | null;
}

export const treeState = reactive<TreeState>({
  roots: [],
  rootNodes: {},
  expanded: new Set<string>(),
  showHidden: false,
  loading: false,
  contextPath: null,
});

function normPath(p: string): string {
  return p.replace(/\\/g, "/").replace(/\/+$/, "");
}

/** 加载（或刷新）一个根文件夹；重复打开同一路径不会重复添加 */
export async function loadRoot(path: string): Promise<void> {
  treeState.loading = true;
  try {
    const node = await readDirTree(path, 2, treeState.showHidden);
    if (!treeState.roots.some((r) => normPath(r) === normPath(path))) {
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
  const idx = treeState.roots.findIndex((r) => normPath(r) === normPath(path));
  if (idx < 0) return;
  const real = treeState.roots[idx];
  treeState.roots.splice(idx, 1);
  delete treeState.rootNodes[real];
  const prefix = `${normPath(real)}/`;
  for (const p of [...treeState.expanded]) {
    const n = normPath(p);
    if (n === normPath(real) || n.startsWith(prefix)) treeState.expanded.delete(p);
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
    if (normPath(n.path) === normPath(path)) return n;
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
  const path = `${parentPath.replace(/[\\/]+$/, "")}/${trimmed}`;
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

/** 删除文件或文件夹，刷新父目录并清理展开状态 */
export async function deleteEntry(
  path: string,
  isDir: boolean
): Promise<string[]> {
  await deletePath(path, isDir);

  // 被删路径及其子路径不再需要展开
  const prefix = `${normPath(path)}/`;
  for (const p of [...treeState.expanded]) {
    const n = normPath(p);
    if (n === normPath(path) || n.startsWith(prefix)) treeState.expanded.delete(p);
  }

  // 删除根文件夹本身：直接从侧边栏移除
  if (treeState.roots.some((r) => normPath(r) === normPath(path))) {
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
