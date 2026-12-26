import site from '../site.config.json';

/**
 * Slots the owner can fill in site.config.json. An empty slot renders nothing.
 * supportUrl: a page where people can support the project, one line in the info panel.
 * sourceUrl: the public repository, one line in the info panel.
 * siteUrl: where the site lives. Used by the build for canonical links, a sitemap and the picture of a shared link, and printed on posters.
 */
export const config: { supportUrl: string; sourceUrl: string; siteUrl: string } = site;
