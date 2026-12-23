// PNG bytes from the app (thumbnails, pinned captures) as something an <img> can show.
// The caller revokes it (URL.revokeObjectURL) when the picture goes.
export function pngUrl(bytes: ArrayBuffer): string {
  return URL.createObjectURL(new Blob([bytes], { type: "image/png" }));
}
