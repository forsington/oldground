# Data licences

The code is MIT, see [LICENSE](LICENSE). The data keeps the licence of its source. All of them allow commercial use. Read at the source on 2026-12-24.

| Data | Used for | Licence | What it asks for |
| --- | --- | --- | --- |
| [Paleobiology Database](https://paleobiodb.org), occurrences, collections, taxa, references, time intervals | Every dot, name, age and reference, and the ages and colours of the time scale | CC0, as stated in the `datainfo` answer of its API. An older post on its site says CC BY 4.0 | Nothing under CC0. Old Ground credits it and links each record |
| [PALEOMAP PaleoAtlas for GPlates](https://zenodo.org/records/10596610), C. R. Scotese, 2016 | Plates and their motions | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | Credit, link, name and link the licence, say what changed |
| [PALEOMAP paleodigital elevation models](https://zenodo.org/records/5460860), C. R. Scotese and N. M. Wright, 2018 | Ancient shorelines, land heights and sea depths | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | Credit, link, name and link the licence, say what changed |
| [Plate model in "Extending full-plate tectonic models into deep time"](https://zenodo.org/records/13635864), A. S. Merdith and others, 2021 | The second line in a town's latitude chart | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | Credit, link, name and link the licence, say what changed |
| [GeoNames](https://www.geonames.org), cities over 5,000 people | Town search | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | Credit, link, name and link the licence, say what changed |
| [Natural Earth](https://www.naturalearthdata.com) | Today's coasts | Public domain | Nothing |
| [PhyloPic](https://www.phylopic.org) | Silhouettes in the cards | CC0, public domain mark, [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) or CC BY 4.0. Others were left out | For the CC BY ones: credit, link, name and link the licence, say what changed. [CREDITS.txt](public/data/shapes/CREDITS.txt) does so for every drawing, and a poster's credit line for the drawing on it |
| [Alegreya Sans](https://github.com/huertatipografica/Alegreya-Sans), Huerta Tipografica | Text | SIL Open Font License 1.1 | Keep the licence with the font, do not sell the font alone. The licence is in [alegreya-sans-LICENSE.txt](public/assets/alegreya-sans-LICENSE.txt), which the build puts beside the fonts in `dist/assets/` |

## What was changed

- The data was built on 2026-12-24 from 2,015,258 records. The 1,686 left out are all older than 540 million years. None lacks a place or an age.
- Finds without a place or an age, and finds older than 540 million years, are left out. Coordinates are rounded to a 16-bit grid.
- Plate rotations are sampled every million years and measured against today's position. The plates are cut into triangles.
- The 109 six-minute elevation maps are resampled to 2048 by 1024 pixels, smoothed slightly and stored as AVIF pictures on a square-root scale. Cells at exactly 0 m are treated as shallow sea. Colours and hill shading are Old Ground's own.
- Towns: parts of a town that is listed already are left out, positions are rounded to 0.001 degrees, and other names are kept only for towns of 100,000 people or more.
- Silhouettes are cropped, reduced to 192 pixels and tinted. Posters use the full outline, recoloured.

Printed posters carry a credit line. Keep it when you sell or share one. The picture that shared links show, `public/card.jpg`, carries a shorter one: "Fossils: Paleobiology Database. Ground: C. R. Scotese and N. M. Wright, changed, CC BY 4.0, creativecommons.org/licenses/by/4.0". "Ground" stands for both PALEOMAP sources above, the plates and the elevation.

## Dates and settings

Dates are those of the rock. A card gives the span that holds four finds in five, taking the closest dated first, and the widest dates below it.

Of the 1,951,927 finds whose rock has a recorded setting, 83% come from the sea or its shore. Sea deltas and estuaries count as shore. Rivers, lakes and their deltas, caves, dunes and anything marked terrestrial count as land.
