import { diffArrays } from 'diff';

/**
 * Turn a diff into replace/insert/delete hunks against the base line array.
 * Every hunk uses a half-open base range: [start, end).
 */
function hunks(base, next) {
  const result = [];
  let index = 0;
  let current = null;

  for (const part of diffArrays(base, next)) {
    if (part.added) {
      if (!current) current = { start: index, end: index, lines: [] };
      current.lines.push(...part.value);
      continue;
    }

    if (part.removed) {
      if (!current) current = { start: index, end: index, lines: [] };
      current.end += part.value.length;
      index += part.value.length;
      continue;
    }

    if (current) {
      result.push(current);
      current = null;
    }
    index += part.value.length;
  }

  if (current) result.push(current);
  return result;
}

const sameLines = (a, b) => a.length === b.length && a.every((line, index) => line === b[index]);

const sameHunk = (a, b) =>
  a.start === b.start && a.end === b.end && sameLines(a.lines, b.lines);

function overlaps(a, b) {
  // An insertion is a point, not an empty range: two different insertions at
  // the same spot still conflict, while an insertion at a range edge is fine.
  if (a.start === b.start) return true;
  if (a.start === a.end && b.start < a.start && a.start < b.end) return true;
  if (b.start === b.end && a.start < b.start && b.start < a.end) return true;
  return Math.max(a.start, b.start) < Math.min(a.end, b.end);
}

/**
 * Line-based three-way merge. It keeps both sides when their edits are in
 * separate regions; overlapping edits are reported as a conflict instead of
 * choosing one side silently.
 */
export function mergeText(baseText, localText, remoteText) {
  const base = String(baseText ?? '').split('\n');
  const local = String(localText ?? '').split('\n');
  const remote = String(remoteText ?? '').split('\n');

  const localHunks = hunks(base, local);
  const remoteHunks = hunks(base, remote);

  for (const left of localHunks) {
    for (const right of remoteHunks) {
      if (!sameHunk(left, right) && overlaps(left, right)) {
        return { text: localText, conflict: true };
      }
    }
  }

  const seen = new Set();
  const all = [];
  for (const hunk of [...localHunks, ...remoteHunks]) {
    const key = `${hunk.start}:${hunk.end}:${JSON.stringify(hunk.lines)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    all.push(hunk);
  }
  all.sort((a, b) => a.start - b.start || a.end - b.end);

  const merged = [];
  let cursor = 0;
  for (const hunk of all) {
    if (hunk.start < cursor) return { text: localText, conflict: true };
    merged.push(...base.slice(cursor, hunk.start), ...hunk.lines);
    cursor = hunk.end;
  }
  merged.push(...base.slice(cursor));

  return { text: merged.join('\n'), conflict: false };
}

/** A title follows the side that changed it; both changing it is ambiguous. */
export function mergeTitle(baseTitle, localTitle, remoteTitle) {
  const base = String(baseTitle ?? '');
  const local = String(localTitle ?? '');
  const remote = String(remoteTitle ?? '');

  if (local === base) return { title: remote, conflict: false };
  if (remote === base || local === remote) return { title: local, conflict: false };
  return { title: local, conflict: true };
}
