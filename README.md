![The continents closing into Pangaea as time runs back 300 million years](docs/drift.webp)

# Old Ground

See where fossils lay on the ancient Earth.

```sh
npm install
npm run dev        # http://127.0.0.1:5311
```

Drag the time scale to move the continents. Finds light up during the span they are dated to, then stay as grey specks. Click one to see what it is, where it was found and which publication the record comes from. Click a spot with many finds to list them. Search for a genus, for everyday words such as "trilobites" or "T. rex", or for your own town.

![Stockholm 430 million years ago with the Silurian finds nearest to it](docs/town.jpg)

Copy the address to share a moment. It keeps the time, the view, the chosen taxon or town and the groups shown. A find or a spot you clicked is not kept. The back button returns to the last taxon or town you chose. On the time scale the arrow keys move a million years, Page Up and Page Down ten, Home and End to either end.

## Accuracy

The lights are 2,013,572 fossil finds from the [Paleobiology Database](https://paleobiodb.org). Each is drawn within 200 metres of its recorded coordinate. They show where people have looked. The colour is that of the group with the most finds on the spot, and white where no group leads.

Where the ground was in the past is a model. Plate motions are from PALEOMAP by C. R. Scotese, land heights and sea depths from Scotese and Wright. Longitudes before about 200 million years ago are a best guess in every such model. Open a town to compare its latitude in a second model.

Dates are those of the rock, so a card gives a span. For a taxon it is the span that holds most of its finds. Of the finds whose rock has a recorded setting, 83% come from the sea or its shore. The rules for both are in [DATA-LICENSES.md](DATA-LICENSES.md#dates-and-settings).

"Fishes" holds fishes with and without jaws. Conodonts, sea squirts and lancelets are under "Everything else".

## Posters

```sh
npm run poster -- --ma 300 --place Stockholm
npm run poster -- --ma 70 --taxon Tyrannosaurus --size 50x70 --pdf
npm run poster -- --ma 90 --size 60x40
```

Sizes are `a4`, `a3`, `a2` or centimetres, at 300 dots per inch unless you set `--dpi`. `--title`, `--zoom` and `--at LAT,LON` are optional. The largest sheet tried is 100 by 70 cm, 11,811 by 8,268 pixels. Files land in `posters/`.

A town's sheet carries its latitude through time. A taxon's carries the ground it was found on. A sheet with neither carries every find along the time scale.

An installed Edge or Chrome does the drawing. A taxon's outline is fetched from PhyloPic when there is a connection.

## Build

`npm run build` writes a static site to `dist/`, with 5,000 genus pages such as `taxon/tyrannosaurus/`. Set `TAXON_PAGES` to change the number.

Three addresses can be set in `site.config.json`:

| Address | Adds |
| --- | --- |
| `siteUrl` | Canonical links, a sitemap, the picture of a shared link and an address on posters |
| `sourceUrl` | A link to the source code in the info panel |
| `supportUrl` | A support link in the info panel |

To rebuild the data, run the numbered scripts in `pipeline/` in order, with [uv](https://docs.astral.sh/uv/).

[NEEDS.md](NEEDS.md) lists what a full version would take.

## Hosting

Set `siteUrl` to the final address, build, and upload the contents of `dist/` to any static host, at the root of a domain or in a folder.

For GitHub Pages, set `siteUrl` (such as `https://<user>.github.io/<repo>/`), commit and push. Then:

1. In the repository's settings, under Pages, choose "GitHub Actions" as the source.
2. In the Actions tab, run the workflow named "Pages".

Run the workflow again after a change. It never starts by itself.

GitHub's terms do not allow Pages for a site that is mainly a shop or a paid service. Donation links are allowed.

## Checks

`npm test` runs 50 tests. Forty points at different ages agree with the [GPlates Web Service](https://gwsdoc.gplates.org) to within 5 km.

`npm run smoke` drives a browser through the main moves and saves screenshots. `npm run smoke:dist` does the same with the built site, under a folder and at the root of a domain. Both pass in Edge, Firefox and WebKit.

With every find shown, the globe runs at 120 frames a second in Firefox and in Edge on an Apple M5 Pro. The conditions are in [docs/checks.md](docs/checks.md).

## Flaws

- The first visit downloads about 17 MB. Opening every card, town and drawing adds about 10 MB, half of it references.
- 51,635 finds carry a name the database has not classified. They are shown, but a search for their group misses them.
- The 1,686 finds older than 540 million years are left out.
- Heights and depths come from one map every five million years, about 20 km to a pixel, and are blended in between. Zoom stops at about 880 km from top to bottom, where they still hold up. Hills are drawn steeper than they are.
- The maps carry some of today's ground back in time, such as the Great Lakes. The Chicxulub crater is there 70 million years ago, four million years before it was made.
- Finds are dated and placed more finely than the maps, so a sea shell can lie on drawn land.
- Where the model's plates part or collide, the ground is patched from the map beneath and can smear.
- A find near a plate edge can be assigned to the wrong side. 3,563 sites on ground that the model counts as younger than the fossil were moved to an older neighbouring plate, and 799 had none nearby.
- Phones have been tried in emulation only.

## Credits

Paleobiology Database and the people who enter its records. C. R. Scotese and N. M. Wright (PALEOMAP). A. S. Merdith and others. GeoNames. Natural Earth. PhyloPic and its artists. Alegreya Sans by Huerta Tipografica. Licences are in [DATA-LICENSES.md](DATA-LICENSES.md).

Code: MIT. Built unattended by AI agents (Claude) in December 2026.
