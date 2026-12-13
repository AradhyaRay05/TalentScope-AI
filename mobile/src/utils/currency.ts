/**
 * Formats coach rates for the Indian market (₹).
 * Converts legacy USD seed strings (e.g. "$150/hr") to realistic INR amounts
 * so no "$" prices appear in the UI even when reading older DB records.
 */
export function formatInrRate(raw?: string | number | null): string | null {
  if (raw == null) return null;
  const str = String(raw).trim();
  if (!str) return null;

  if (str.includes('₹')) return str;

  const usdMatch = str.match(/^\$\s*([\d,.]+)(.*)$/);
  if (usdMatch) {
    const num = parseFloat(usdMatch[1].replace(/,/g, ''));
    const suffix = usdMatch[2] || '';
    if (!Number.isNaN(num)) {
      const inr = Math.max(299, Math.round((num * 10) / 50) * 50);
      return `₹${inr.toLocaleString('en-IN')}${suffix}`;
    }
  }

  return str.replace(/\$/g, '₹');
}
