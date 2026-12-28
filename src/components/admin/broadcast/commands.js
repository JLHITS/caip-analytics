import { NodeSelection, TextSelection } from '@tiptap/pm/state';

const CONTAINERS = ['doc', 'box', 'pictureText'];
const WITH_SETTINGS = ['picture', 'pictureText', 'emailButton', 'box', 'newsItem'];

/** The picture, button or box being worked on, so its settings can be shown. */
export function activeBlock({ selection }) {
  if (selection instanceof NodeSelection && WITH_SETTINGS.includes(selection.node.type.name)) {
    return { type: selection.node.type.name, pos: selection.from, attrs: selection.node.attrs };
  }
  const { $from } = selection;
  for (let depth = $from.depth; depth > 0; depth -= 1) {
    const node = $from.node(depth);
    if (WITH_SETTINGS.includes(node.type.name)) return { type: node.type.name, pos: $from.before(depth), attrs: node.attrs };
  }
  return null;
}

/**
 * Starts a change with the cursor back in the email straight away. TipTap's own
 * focus waits a frame, and loses anything typed before then.
 */
export function edit(editor) {
  editor.view.focus();
  return editor.chain();
}

/** Changes a block's settings without losing the selection, which would close its panel. */
export function setBlockAttrs(editor, pos, attrs, { history = true } = {}) {
  const { tr } = editor.state;
  Object.entries(attrs).forEach(([key, value]) => tr.setNodeAttribute(pos, key, value));
  if (!history) tr.setMeta('addToHistory', false);
  editor.view.dispatch(tr);
}

/**
 * Adds a block after the one being edited, or in place of an empty line, and
 * selects it so its settings open. `at` puts it at a position instead, for drops.
 */
export function insertBlock(editor, json, { at } = {}) {
  const { state } = editor;
  const node = state.schema.nodeFromJSON(json);
  const { selection } = state;
  const $from = at === undefined ? selection.$from : state.doc.resolve(at);
  let depth = $from.depth;
  while (depth > 0) {
    const index = $from.indexAfter(depth);
    if (CONTAINERS.includes($from.node(depth).type.name) && $from.node(depth).canReplaceWith(index, index, node.type)) break;
    depth -= 1;
  }
  let from = at === undefined ? selection.to : at;
  let to = from;
  if ($from.depth > depth) {
    const line = $from.node(depth + 1);
    to = $from.after(depth + 1);
    from = line.type.name === 'paragraph' && !line.content.size ? $from.before(depth + 1) : to;
  }
  const tr = state.tr.replaceWith(from, to, node);
  const inserted = tr.doc.nodeAt(from);
  if (inserted?.isAtom) tr.setSelection(NodeSelection.create(tr.doc, from));
  else tr.setSelection(TextSelection.near(tr.doc.resolve(from + 1)));
  editor.view.dispatch(tr.scrollIntoView());
  editor.view.focus();
}

/** Swaps the block being edited with the one above (-1) or below (1). */
export function moveBlock(editor, direction) {
  const { doc, selection, tr } = editor.state;
  const index = selection.$from.index(0);
  const target = index + direction;
  if (target < 0 || target >= doc.childCount) return;
  let start = 0;
  for (let i = 0; i < index; i += 1) start += doc.child(i).nodeSize;
  const block = doc.child(index);
  const sibling = doc.child(target);
  const to = direction < 0 ? start - sibling.nodeSize : start + sibling.nodeSize;
  tr.delete(start, start + block.nodeSize).insert(to, block);
  const shift = to - start;
  tr.setSelection(selection instanceof NodeSelection
    ? NodeSelection.create(tr.doc, selection.from + shift)
    : TextSelection.create(tr.doc, selection.anchor + shift, selection.head + shift));
  editor.view.dispatch(tr.scrollIntoView());
  editor.view.focus();
}

export function removeBlock(editor, { pos }) {
  const node = editor.state.doc.nodeAt(pos);
  if (!node) return;
  editor.view.dispatch(editor.state.tr.delete(pos, pos + node.nodeSize));
  editor.view.focus();
}

/** Puts a line of text beside a picture, or takes a picture back out on its own. */
export function togglePictureText(editor, { pos }) {
  const { schema, doc, tr } = editor.state;
  const node = doc.nodeAt(pos);
  if (!node) return;
  const { src, alt, href, caption, frame, naturalWidth, naturalHeight, uploadId } = node.attrs;
  const shared = { src, alt, href, frame, naturalWidth, naturalHeight, uploadId };
  if (node.type.name === 'picture') {
    const text = caption ? [schema.text(caption)] : [];
    tr.replaceWith(pos, pos + node.nodeSize, schema.nodes.pictureText.create(shared, schema.nodes.paragraph.create(null, text)));
    tr.setSelection(TextSelection.near(tr.doc.resolve(pos + 2)));
  } else {
    tr.replaceWith(pos, pos + node.nodeSize, [schema.nodes.picture.create(shared), ...node.content.content]);
    tr.setSelection(NodeSelection.create(tr.doc, pos));
  }
  editor.view.dispatch(tr);
  editor.view.focus();
}

/** Where a picture that's still uploading has got to, since typing moves it. */
export function findUpload(doc, uploadId) {
  let found = null;
  doc.descendants((node, pos) => {
    if (node.attrs.uploadId === uploadId) found = pos;
    return found === null;
  });
  return found;
}
