export function normalizeCanonicalUrl(
  value: string,
  sourceUrl?: string,
): string | null {
  if (!value.trim()) return null;

  try {
    const url = new URL(value.trim(), sourceUrl);
    if (!/^https?:$/.test(url.protocol) || url.username || url.password) {
      return null;
    }
    url.hash = "";
    return url.toString();
  } catch {
    return null;
  }
}
