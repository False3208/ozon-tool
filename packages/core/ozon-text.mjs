export const containsHan = value => /[\u3400-\u9fff]/u.test(String(value || ''));
// Keep the source label in Product/Variant.name; only the platform-facing style label is reduced.
export function ozonStyleLabel(value) {
  const text=String(value||'').trim();
  if(!containsHan(text))return text;
  const code=text.match(/^([A-Za-z0-9][A-Za-z0-9._-]{0,79})(?=\s|【|\[|$)/)?.[1];
  return code || text;
}
