// Pack text helpers: semantic MathML fractions, speech text, small formatters.

export function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

const FRAC_RE = /\[\[frac\s+(-?\d+)\s+(\d+)\]\]/g;

/** Pack text → HTML with semantic MathML fractions. Input is escaped first, so it is safe to inject. */
export function richText(s) {
  return escapeHtml(s).replace(FRAC_RE, (_, n, d) =>
    `<math class="frac" aria-label="${n} over ${d}"><mfrac><mn>${n}</mn><mn>${d}</mn></mfrac></math>`);
}

/** Pack text → plain text for speech synthesis and aria labels. */
export function speechText(s) {
  return String(s ?? '').replace(FRAC_RE, (_, n, d) => `${n} over ${d}`);
}

/** Pack text → plain text with fractions as a/b. */
export function plainText(s) {
  return String(s ?? '').replace(FRAC_RE, (_, n, d) => `${n}/${d}`);
}

export function pct(p) {
  return `${Math.round(p * 100)}%`;
}

export function download(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Move focus to an element (by id) after React has painted. */
export function focusId(id) {
  requestAnimationFrame(() => {
    const el = document.getElementById(id);
    if (!el) return;
    if (!el.hasAttribute('tabindex') && !/^(A|BUTTON|INPUT|SELECT|TEXTAREA)$/.test(el.tagName)) el.setAttribute('tabindex', '-1');
    el.focus();
  });
}
