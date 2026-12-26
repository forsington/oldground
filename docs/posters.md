# Posters

```sh
npm run poster -- --ma 300 --place Stockholm
npm run poster -- --ma 70 --taxon Tyrannosaurus --size 50x70 --pdf
npm run poster -- --ma 90 --size 60x40
```

Sizes are `a4`, `a3`, `a2` or centimetres, at 300 dots per inch unless you set `--dpi`. `--title`, `--zoom` and `--at LAT,LON` are optional. The largest sheet tried is 100 by 70 cm, 11,811 by 8,268 pixels. Files land in `posters/`.

A town's sheet carries its latitude through time. A taxon's carries the ground it was found on. A sheet with neither carries every find along the time scale.

An installed Edge or Chrome does the drawing. A taxon's outline is fetched from PhyloPic when there is a connection.
