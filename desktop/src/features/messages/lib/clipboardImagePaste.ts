//! Image paste for engines that hand the composer an empty DataTransfer.
//!
//! WebKitGTK — the engine behind the Linux desktop build — fires `paste` with
//! a DataTransfer that is completely empty when the system clipboard holds an
//! image: `types` is `[]`, `items` is empty, and `files.length` is 0. Verified
//! on WebKitGTK 2.52.3 with a PNG on the X11 clipboard. The engine still
//! pastes the image itself (it inserts an `<img>` into the contenteditable),
//! but Tiptap has no image node to put it in, so the paste silently vanishes
//! and no attachment is ever uploaded.
//!
//! The async clipboard API returns that same image correctly on the same
//! engine, so a paste carrying no DataTransfer payload falls back to it.
//! Text paste is unaffected: `getData("text/plain")` still returns the text
//! even though `types` is empty, which is what `hasNoDataTransferPayload`
//! keys off to stay out of the way.

/** Prefix every image MIME type shares. */
const IMAGE_PREFIX = "image/";

/**
 * True when this paste event carries nothing the composer can act on — no
 * file, no plain text, no HTML. On Chromium/WebKit-on-macOS an image paste
 * never looks like this (the file item is present), so the async fallback
 * only ever runs where the DataTransfer is genuinely empty.
 */
export function hasNoDataTransferPayload(
  clipboardData: DataTransfer | null | undefined,
): boolean {
  if (!clipboardData) return true;
  if (Array.from(clipboardData.items ?? []).length > 0) return false;
  if ((clipboardData.files?.length ?? 0) > 0) return false;
  if (clipboardData.getData("text/plain")) return false;
  if (clipboardData.getData("text/html")) return false;
  return true;
}

/** `image/png` → `png`, `image/svg+xml` → `svg`. */
function extensionFor(type: string): string {
  const subtype = type.slice(IMAGE_PREFIX.length).split("+")[0];
  return subtype || "png";
}

/**
 * Reads an image off the system clipboard through the async clipboard API.
 *
 * Returns null — never throws — when the API is missing, the read is denied,
 * or the clipboard holds no image, so callers can fall through to whatever
 * they would have done anyway.
 */
export async function readClipboardImageFile(
  clipboard: Clipboard | undefined = globalThis.navigator?.clipboard,
  timestamp: number = Date.now(),
): Promise<File | null> {
  if (!clipboard?.read) return null;
  let items: ClipboardItems;
  try {
    items = await clipboard.read();
  } catch {
    return null;
  }
  for (const item of items) {
    const type = item.types.find((candidate) =>
      candidate.startsWith(IMAGE_PREFIX),
    );
    if (!type) continue;
    try {
      const blob = await item.getType(type);
      return new File(
        [blob],
        `pasted-image-${timestamp}.${extensionFor(type)}`,
        {
          type,
        },
      );
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * The tail of the composer's paste pipeline, reached once every richer
 * handler (file, code block, agent snapshot, mention HTML) has declined the
 * paste.
 *
 * Nudges the composer for multi-line text, then takes the paste over when the
 * DataTransfer carries nothing at all — the WebKitGTK image case above. There
 * is nothing to lose by claiming that paste: the engine would otherwise
 * insert an `<img>` Tiptap has no node for.
 *
 * Returns true when the paste has been handled and must not fall through.
 */
export function handleComposerPasteTail(
  event: ClipboardEvent,
  {
    onMultilineText,
    uploadFile,
  }: { onMultilineText: () => void; uploadFile: (file: File) => void },
): boolean {
  if ((event.clipboardData?.getData("text/plain") ?? "").includes("\n")) {
    onMultilineText();
  }
  if (!hasNoDataTransferPayload(event.clipboardData)) return false;
  event.preventDefault();
  void readClipboardImageFile().then((file) => {
    if (file) uploadFile(file);
  });
  return true;
}
