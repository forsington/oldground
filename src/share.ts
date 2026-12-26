/**
 * Used by the build only. Services that show a card for a link read the page's head and run no script,
 * and most of them follow only an absolute address. With an empty `site` the addresses stay as they are.
 */
export function shareHead(html: string, o: { site: string; path?: string; title?: string; about?: string }): string {
  const root = o.site.replace(/\/+$/, ''), address = `${root}/${o.path ?? ''}`;
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
  const set = (name: string, text: string) => {
    html = html.replace(new RegExp(`(<meta (?:name|property)="${name}" content=")[^"]*`), (_, before) => before + esc(text));
  };
  if (o.title) {
    html = html.replace(/<title>.*?<\/title>/, () => `<title>${esc(o.title!)}</title>`);
    set('og:title', o.title);
  }
  if (o.about) { set('description', o.about); set('og:description', o.about); }
  if (!root) return html;
  set('og:image', `${root}/card.jpg`);
  return html.replace('</head>', () => `  <meta property="og:url" content="${esc(address)}" />\n    <link rel="canonical" href="${esc(address)}" />\n  </head>`);
}

/** What is wrong with `siteUrl`, in one sentence, or null. A typo there would otherwise show only on the live site. */
export function siteProblem(site: string): string | null {
  if (!site || (/^https?:\/\/[^\s/?#"<>\\][^\s?#"<>\\]*$/.test(site) && URL.canParse(site))) return null;
  return `site.config.json: siteUrl is ${JSON.stringify(site)}, which is not a full address. Write it like "https://example.org/oldground/", without spaces, ? or #, or leave it empty.`;
}
