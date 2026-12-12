import path from "node:path";

export function slugify(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60);
}

export function sanitizeFilename(filename: string): string {
  return path.basename(filename).replace(/[^a-zA-Z0-9._-]/g, "-");
}

/**
 * Resolve a write path under outDir and refuse path traversal.
 */
export function resolveSafeOutputPath(outDir: string, filename: string): string {
  const base = path.resolve(outDir);
  const safeName = sanitizeFilename(filename);
  const full = path.resolve(base, safeName);
  const relative = path.relative(base, full);
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error(`Refusing to write outside output directory: ${filename}`);
  }
  return full;
}

export function buildDigestFilename(topic: string, now: Date = new Date()): string {
  const stamp = now.toISOString().slice(0, 10);
  return `${stamp}-${slugify(topic) || "digest"}.md`;
}
