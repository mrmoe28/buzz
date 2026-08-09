import assert from "node:assert/strict";
import test from "node:test";

import {
  handleComposerPasteTail,
  hasNoDataTransferPayload,
  readClipboardImageFile,
} from "./clipboardImagePaste.ts";

/** Minimal DataTransfer stand-in: only what the guard reads. */
function dataTransfer({ data = {}, files = [], items = [] } = {}) {
  return {
    files,
    getData: (type) => data[type] ?? "",
    items,
  };
}

/** Minimal ClipboardItem stand-in. */
function clipboardItem(types, blobs = {}) {
  return {
    getType: async (type) => {
      const blob = blobs[type];
      if (!blob) throw new Error(`no ${type}`);
      return blob;
    },
    types,
  };
}

test("an empty DataTransfer is what WebKitGTK reports for an image paste", () => {
  assert.equal(hasNoDataTransferPayload(dataTransfer()), true);
  assert.equal(hasNoDataTransferPayload(null), true);
});

test("a paste carrying anything usable is left alone", () => {
  assert.equal(
    hasNoDataTransferPayload(dataTransfer({ data: { "text/plain": "hi" } })),
    false,
  );
  assert.equal(
    hasNoDataTransferPayload(dataTransfer({ data: { "text/html": "<b>hi" } })),
    false,
  );
  assert.equal(
    hasNoDataTransferPayload(dataTransfer({ items: [{ kind: "file" }] })),
    false,
  );
  assert.equal(hasNoDataTransferPayload(dataTransfer({ files: [{}] })), false);
});

test("an image on the clipboard becomes an upload-ready File", async () => {
  const blob = new Blob([new Uint8Array([1, 2, 3])], { type: "image/png" });
  const file = await readClipboardImageFile(
    { read: async () => [clipboardItem(["image/png"], { "image/png": blob })] },
    1700000000000,
  );
  assert.ok(file);
  assert.equal(file.name, "pasted-image-1700000000000.png");
  assert.equal(file.type, "image/png");
  assert.equal(file.size, 3);
});

test("the +xml suffix does not leak into the filename", async () => {
  const blob = new Blob(["<svg/>"], { type: "image/svg+xml" });
  const file = await readClipboardImageFile(
    {
      read: async () => [
        clipboardItem(["image/svg+xml"], { "image/svg+xml": blob }),
      ],
    },
    1,
  );
  assert.equal(file?.name, "pasted-image-1.svg");
});

test("a clipboard with no image, or none readable, yields null", async () => {
  assert.equal(await readClipboardImageFile(undefined), null);
  assert.equal(await readClipboardImageFile({}), null);
  assert.equal(
    await readClipboardImageFile({
      read: async () => [clipboardItem(["text/plain"])],
    }),
    null,
  );
  assert.equal(
    await readClipboardImageFile({
      read: async () => {
        throw new Error("denied");
      },
    }),
    null,
  );
});

/** Minimal ClipboardEvent stand-in. */
function pasteEvent(clipboardData) {
  let prevented = false;
  return {
    clipboardData,
    get defaultPrevented() {
      return prevented;
    },
    preventDefault: () => {
      prevented = true;
    },
  };
}

test("an empty paste is claimed and uploads the clipboard image", async () => {
  const blob = new Blob([new Uint8Array([1])], { type: "image/png" });
  const uploaded = [];
  globalThis.navigator ??= {};
  const previous = globalThis.navigator.clipboard;
  globalThis.navigator.clipboard = {
    read: async () => [clipboardItem(["image/png"], { "image/png": blob })],
  };
  try {
    const event = pasteEvent(dataTransfer());
    assert.equal(
      handleComposerPasteTail(event, {
        onMultilineText: () => {},
        uploadFile: (file) => uploaded.push(file),
      }),
      true,
    );
    assert.equal(event.defaultPrevented, true);
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(uploaded.length, 1);
    assert.equal(uploaded[0].type, "image/png");
  } finally {
    globalThis.navigator.clipboard = previous;
  }
});

test("a text paste falls through untouched, scrolling when multi-line", () => {
  let scrolled = 0;
  const event = pasteEvent(dataTransfer({ data: { "text/plain": "a\nb" } }));
  assert.equal(
    handleComposerPasteTail(event, {
      onMultilineText: () => scrolled++,
      uploadFile: () => assert.fail("must not upload"),
    }),
    false,
  );
  assert.equal(scrolled, 1);
  assert.equal(event.defaultPrevented, false);
});
