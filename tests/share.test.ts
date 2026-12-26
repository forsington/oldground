import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { shareHead, siteProblem } from '../src/share';

const page = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const tag = (html: string, name: string) => new RegExp(`<meta (?:name|property)="${name}" content="([^"]*)"`).exec(html)?.[1];

describe('the card of a shared link', () => {
  it('has its tags in the page, described by the first sentence of the README', () => {
    const want = { 'og:type': 'website', 'og:title': 'Old Ground', 'og:image': 'card.jpg', 'og:image:width': '1200', 'og:image:height': '630', 'twitter:card': 'summary_large_image' };
    for (const [name, text] of Object.entries(want)) expect(tag(page, name), name).toBe(text);
    const first = /^See where .*$/m.exec(readFileSync(new URL('../README.md', import.meta.url), 'utf8'))![0];
    expect(tag(page, 'description')).toBe(first);
    expect(tag(page, 'og:description')).toBe(first);
    expect(tag(page, 'og:image:alt')).toBeTruthy();
  });
  it('gets absolute addresses from siteUrl, with or without a last slash', () => {
    for (const site of ['https://example.org/oldground', 'https://example.org/oldground/']) {
      const home = shareHead(page, { site }), genus = shareHead(page, { site, path: 'taxon/smilodon/', title: 'A "title"', about: 'Costs $1 & more' });
      expect(tag(home, 'og:image')).toBe('https://example.org/oldground/card.jpg');
      expect(tag(home, 'og:url')).toBe('https://example.org/oldground/');
      expect(home).toContain('<link rel="canonical" href="https://example.org/oldground/" />');
      expect(tag(genus, 'og:image')).toBe('https://example.org/oldground/card.jpg');
      expect(tag(genus, 'og:url')).toBe('https://example.org/oldground/taxon/smilodon/');
      expect(tag(genus, 'og:title')).toBe('A &quot;title&quot;');
      expect(tag(genus, 'og:description')).toBe('Costs $1 &amp; more');
      expect(tag(genus, 'description')).toBe('Costs $1 &amp; more');
    }
  });
  it('stays relative without siteUrl', () => {
    const html = shareHead(page, { site: '' });
    expect(html).toBe(page);
    expect(html).not.toContain('og:url');
  });
  it('stops the build for a siteUrl that is not a full address', () => {
    for (const good of ['', 'https://example.org', 'https://example.org/oldground', 'https://example.org/oldground/', 'http://localhost:8080/']) expect(siteProblem(good), good).toBeNull();
    for (const bad of ['not an address', ' ', 'example.org/oldground', '//example.org', 'https://', 'https:///oldground', 'https:/example.org', 'ftp://example.org', 'https://example.org/my oldground', 'https://example.org/ ', 'https://example.org/?a=1', 'https://example.org/#top', 'https://exa<mple.org', 'https://example.org:port/']) {
      expect(siteProblem(bad), bad).toContain('site.config.json');
      expect(siteProblem(bad), bad).toContain(JSON.stringify(bad));
    }
  });
});
