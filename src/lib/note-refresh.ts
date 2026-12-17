export type NoteContent = {
  title?: string | null;
  body?: string | null;
};

export type SelectionSnapshot = {
  root: HTMLElement;
  start: number[];
  startOffset: number;
  end: number[];
  endOffset: number;
};

export type RangePosition = {
  start: Node;
  startOffset: number;
  end: Node;
  endOffset: number;
};

/** True when a server copy has the same text the editor already shows. */
export const isSameNoteContent = (
  latest: NoteContent,
  base: { title: string; body: string },
): boolean =>
  String(latest.title ?? '') === base.title && String(latest.body ?? '') === base.body;

/** Path of child indexes from root to node, or null if node is not under root. */
export const nodePath = (root: Node, node: Node): number[] | null => {
  const path: number[] = [];
  let current: Node | null = node;
  while (current && current !== root) {
    const parent = current.parentNode;
    if (!parent) return null;
    path.unshift(Array.prototype.indexOf.call(parent.childNodes, current));
    current = parent;
  }
  return current === root ? path : null;
};

export const nodeFromPath = (root: Node, path: number[]): Node | null => {
  let current: Node | null = root;
  for (const index of path) {
    current = current?.childNodes[index] ?? null;
    if (!current) return null;
  }
  return current;
};

export const clampOffset = (node: Node, offset: number): number => {
  const max = node.nodeType === 3 ? (node.textContent ?? '').length : node.childNodes.length;
  return Math.max(0, Math.min(offset, max));
};

/** Remember the caret position inside a root before the root's content changes. */
export const snapshotRange = (root: HTMLElement, range: Range): SelectionSnapshot | null => {
  const start = nodePath(root, range.startContainer);
  const end = nodePath(root, range.endContainer);
  if (!start || !end) return null;
  return { root, start, startOffset: range.startOffset, end, endOffset: range.endOffset };
};

/**
 * Find the saved caret nodes in the new content and clamp the offsets. The old
 * nodes are gone, so the returned nodes come from the replacement tree.
 */
export const positionFromSnapshot = (snapshot: SelectionSnapshot): RangePosition | null => {
  const start = nodeFromPath(snapshot.root, snapshot.start);
  const end = nodeFromPath(snapshot.root, snapshot.end);
  if (!start || !end) return null;
  return {
    start,
    startOffset: clampOffset(start, snapshot.startOffset),
    end,
    endOffset: clampOffset(end, snapshot.endOffset),
  };
};
