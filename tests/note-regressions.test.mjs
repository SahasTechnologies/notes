import assert from 'node:assert/strict';
import test from 'node:test';
import { renderMarkdown } from '../src/integrations/markdown-render.mjs';
import {
  isSameNoteContent,
  positionFromSnapshot,
  snapshotRange,
} from '../src/lib/note-refresh.ts';

const textNode = (value) => ({
  nodeType: 3,
  textContent: value,
  childNodes: [],
  parentNode: null,
});

const elementNode = (children = []) => {
  const node = { nodeType: 1, childNodes: [], parentNode: null };
  node.childNodes = children;
  for (const child of children) child.parentNode = node;
  return node;
};

test('Markdown images never use lazy loading', () => {
  const html = renderMarkdown('![shot](https://imgpush.shimpi.dev/abc.png)');
  assert.match(html, /<img[^>]+src="https:\/\/imgpush\.shimpi\.dev\/abc\.png"/);
  assert.doesNotMatch(html, /loading=/);
});

test('an image inside a numbered list still renders and loads at once', () => {
  const html = renderMarkdown(
    '1. **Gantt Charts**\n    ![alt](https://imgpush.shimpi.dev/3Ltyo.png)',
  );
  assert.match(html, /<img[^>]+src="https:\/\/imgpush\.shimpi\.dev\/3Ltyo\.png"/);
  assert.doesNotMatch(html, /loading=/);
});

test('raw HTML image blocks lose a lazy loading attribute', () => {
  const html = renderMarkdown(
    '<div class="image-block" data-align="center"><img src="https://imgpush.shimpi.dev/abc.png" alt="shot" loading="lazy"></div>',
  );
  assert.match(html, /<img[^>]+src="https:\/\/imgpush\.shimpi\.dev\/abc\.png"/);
  assert.doesNotMatch(html, /loading=/);
});

test('the same title and body count as unchanged, even with new metadata', () => {
  const latest = { title: 'P1', body: 'Same text', html: '<p>Same text</p>', synced_at: 'new' };
  assert.equal(isSameNoteContent(latest, { title: 'P1', body: 'Same text' }), true);
  assert.equal(isSameNoteContent({ ...latest, body: 'New text' }, { title: 'P1', body: 'Same text' }), false);
  assert.equal(isSameNoteContent({ ...latest, title: 'P2' }, { title: 'P1', body: 'Same text' }), false);
});

test('a caret snapshot finds the same place after the editor HTML is replaced', () => {
  const oldText = textNode('Apparently it says we have 30 weeks');
  const oldSecond = elementNode([oldText]);
  const oldRoot = elementNode([elementNode([textNode('First')]), oldSecond, elementNode([textNode('Last')])]);

  const snapshot = snapshotRange(oldRoot, {
    startContainer: oldText,
    startOffset: 12,
    endContainer: oldText,
    endOffset: 12,
  });
  assert.ok(snapshot);

  const newText = textNode('Apparently it says we have 30 weeks to work');
  const newSecond = elementNode([newText]);
  const newRoot = elementNode([elementNode([textNode('First')]), newSecond, elementNode([textNode('Last')])]);
  snapshot.root = newRoot;

  const position = positionFromSnapshot(snapshot);
  assert.ok(position);
  assert.equal(position.start, newText);
  assert.equal(position.startOffset, 12);
  assert.equal(position.end, newText);
  assert.equal(position.endOffset, 12);
});

test('a caret offset is clamped if the new text is shorter', () => {
  const oldText = textNode('A long paragraph');
  const oldRoot = elementNode([elementNode([oldText])]);
  const snapshot = snapshotRange(oldRoot, {
    startContainer: oldText,
    startOffset: 14,
    endContainer: oldText,
    endOffset: 14,
  });
  assert.ok(snapshot);

  const newText = textNode('Short');
  snapshot.root = elementNode([elementNode([newText])]);
  const position = positionFromSnapshot(snapshot);
  assert.ok(position);
  assert.equal(position.start, newText);
  assert.equal(position.startOffset, 5);
});

test('a caret outside the root has no snapshot', () => {
  const root = elementNode([elementNode([textNode('Inside')])]);
  const outside = textNode('Outside');
  const snapshot = snapshotRange(root, {
    startContainer: outside,
    startOffset: 1,
    endContainer: outside,
    endOffset: 1,
  });
  assert.equal(snapshot, null);
});
