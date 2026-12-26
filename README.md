<h1 align="center">Old Ground</h1>

<p align="center"><img src="docs/drift.webp" alt="The continents closing into Pangaea as time runs back 300 million years" width="640"></p>

<p align="center">
See where fossils lay on the ancient Earth.
<br><a href="https://oldground.f0.rs/"><b>oldground.f0.rs</b></a>
</p>

Drag the time scale to move the continents. Finds light up during the span they are dated to, then stay as grey specks. Click one to see what it is, where it was found and which publication the record comes from. Click a spot with many finds to list them. Search for a genus, for everyday words such as "trilobites" or "T. rex", or for your own town.

The lights are 2,013,572 fossil finds from the [Paleobiology Database](https://paleobiodb.org). Each is drawn within 200 metres of its recorded coordinate. They show where people have looked. Where the ground was in the past is a model.

<p align="center"><img src="docs/town.jpg" alt="Stockholm 430 million years ago with the Silurian finds nearest to it" width="640"></p>

### Run it locally

```sh
npm install
npm run dev   # then open http://127.0.0.1:5311
```

Tested with [Node.js](https://nodejs.org/) 24. The data is in the repository. `npm test` runs the type check and 50 tests.

### Documentation

- [Accuracy](docs/accuracy.md): what is recorded, what is a model and how finds are dated
- [Flaws](docs/flaws.md): what is wrong, left out or untried
- [Checks](docs/checks.md): the tests, the browsers and the speed
- [Links and keys](docs/keys.md): what a copied address keeps, and the keys of the time scale
- [Posters](docs/posters.md): a town, a taxon or a moment as a print
- [Build and hosting](docs/build.md): the static site, its three addresses and GitHub Pages
- [Data licences](DATA-LICENSES.md): each source, its licence and what was changed
- [What a full version would take](NEEDS.md)

### Credits

Paleobiology Database and the people who enter its records. C. R. Scotese and N. M. Wright (PALEOMAP). A. S. Merdith and others. GeoNames. Natural Earth. PhyloPic and its artists. Alegreya Sans by Huerta Tipografica. Licences are in [DATA-LICENSES.md](DATA-LICENSES.md).

Built unattended by AI agents (Claude) in December 2026.

### Licence

- The code: [MIT](LICENSE)
- The data: each source keeps its own licence, and all of them allow commercial use. See [DATA-LICENSES.md](DATA-LICENSES.md).
