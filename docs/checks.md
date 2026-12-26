# Checks

`npm test` runs 50 tests. Forty points at different ages agree with the [GPlates Web Service](https://gwsdoc.gplates.org) to within 5 km.

`npm run smoke` drives a browser through the main moves and saves screenshots. `npm run smoke:dist` does the same with the built site, under a folder and at the root of a domain. Both pass in Edge, Firefox and WebKit.

With every find shown, the globe runs at 120 frames a second in Firefox and in Edge on an Apple M5 Pro.

## Speed

On an M5 Pro at 1440 by 900 and double pixel density, with every find drawn and the browsers run without a window, Firefox 162 draws 120 frames a second and Edge 159 60, while time runs back and while the globe is dragged. Ninety-nine frames in a hundred take at most 16.8 ms in both.

Edge without a window draws no faster than 60 frames a second, so its figure above says nothing about a visitor's Edge or Chrome. In a visible Edge 159 window of 1512 by 860, on 26 December 2026, the page's animation callbacks came every 8.3 ms on average, which is 120 a second, 95 in a hundred within 10.2 ms and the longest after 27 ms. That held for 48 seconds of the page as it opens and runs by itself, and for 48 seconds of dragging the globe.
