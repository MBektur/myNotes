const RASTER = new Set(["image/jpeg", "image/png", "image/webp", "image/gif", "image/avif", "image/heic", "image/heif", "image/bmp"])

/** Faylni échishta ishlitilidighan tip. Tonush bolmighini "octet-stream": brauzér uni sehipe qilip achmaydu. */
export function displayType(stored: string, kind: "image" | "pdf"): string {
  if (kind === "pdf") return "application/pdf"
  const type = stored.split(";")[0].trim().toLowerCase()
  return RASTER.has(type) || type === "image/svg+xml" ? type : "application/octet-stream"
}
