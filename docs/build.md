# Build

`npm run build` writes a static site to `dist/`, with 5,000 genus pages such as `taxon/tyrannosaurus/`. Set `TAXON_PAGES` to change the number.

Three addresses can be set in `site.config.json`:

| Address | Adds |
| --- | --- |
| `siteUrl` | Canonical links, a sitemap, the picture of a shared link and an address on posters |
| `sourceUrl` | A link to the source code in the info panel |
| `supportUrl` | A support link in the info panel |

To rebuild the data, run the numbered scripts in `pipeline/` in order, with [uv](https://docs.astral.sh/uv/).

[NEEDS.md](../NEEDS.md) lists what a full version would take.

## Hosting

Set `siteUrl` to the final address, build, and upload the contents of `dist/` to any static host, at the root of a domain or in a folder.

For GitHub Pages, set `siteUrl` (such as `https://<user>.github.io/<repo>/`), commit and push. Then:

1. In the repository's settings, under Pages, choose "GitHub Actions" as the source.
2. In the Actions tab, run the workflow named "Pages".

Run the workflow again after a change. It never starts by itself.

GitHub's terms do not allow Pages for a site that is mainly a shop or a paid service. Donation links are allowed.
