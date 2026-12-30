# Easter Map Game

An injectable OpenLayers-based game module that can be added to any web application using OpenLayers maps.

## Project Structure

- `/easter` - Main game module (TypeScript)

  - Builds to a single injectable JavaScript file
  - Uses OpenLayers for map interactions
  - Zero dependencies except OpenLayers types

- `/example` - Test application

  - Simple OpenLayers map setup
  - Dutch projection (EPSG:28992)
  - PDOK background layer
  - Example of game integration

- `/dev` - Development environment
  - Gateway server for development
  - Development scripts
  - tmux-based development setup

## Development

1. Start the development environment:

```
./dev/serve.sh
```

This will start:

- Gateway on port 8080
- Easter module build in watch mode
- Example project
- (Future) API server

2. Visit http://localhost:8080 to see the example application

## Integration

1. Include the built JavaScript file:

```html
<script src="path/to/easter.js"></script>
```

2. Check for availability and activate:

```javascript
if (window.**MAP_GAME**?.available) {
  window.**MAP_GAME**.instance.activate(olMap); // Pass OpenLayers map instance
}
```

## Building

From the easter directory:

```
cd easter
npm run build
```

The built file will be available at `easter/dist/easter.js`

## Snake

Snake is back from the AERIUS calculator, where it was an easter egg in 2015 and 2016. Pick it in the game list. The
snake moves over AERIUS hexagons in six directions. Eat the red hexagon fruit to grow and reach the goal of each level;
the snake keeps its length into the next level. If it bites itself, you start again at level 1. There are six levels,
each with its own place, speed and goal: in NL the levels of the old game, in the UK six nature sites in
Northern Ireland.

Controls: the numpad (7, 8, 9, 4, 5 and 6) or the letter keys U, I, O, J, K and L. The panel shows which key goes
where. The keys only work while a level runs, and not while you type in a field.

## Tetris

The hexagonal Tetris from the 2021 calculator easter egg, back on the AERIUS receptor grid. The arena stands in the IJmeer for NL, where it used to, and in Lough Neagh for UK. Move with the arrow keys or A, S and D, and rotate with Up, Q, E or Shift. A zigzag row that is full from wall to wall is cleared. Every 10 lines is a new level, and each level is a little faster. The best score is kept in the browser.

## Ice age (2026 edition)

In NL the module starts with the ice age: the Saalian ice sheet, about 150,000 years ago, comes down over the map as
AERIUS hexagons, to Mendelssohn's The Hebrides, and then melts back. Level-1 hexagons make up every edge; behind the
front they join into hexagons of the higher levels. The ice stops and melts where it does in the short film "How ice
and sea made the Netherlands", and the meltwater lakes fill behind it as they do there. The ice flows smoothly with
the music: it keeps pace with its big turns, and goes a little faster where the notes come thick and strong (marked by
ear in `tools/ice/marks.json`), but never moves on a single note. Glints and stars on the ice follow how loud the
music is. At the end a card links to the film. The other games stay in the game list. UK keeps Game of Life as its
first game and has no ice age.

Controls: Play/Pause, Replay, a bar to drag through the run, Advance, Recede and a music toggle. The music plays with
the default run. Shift+drag on the map pulls the ice out or pushes it back: growing follows the film's advance, melting
its retreat. The ice is drawn with WebGL.

### Assets

`easter/assets/ice/` holds what the ice age needs:

- `fields.bin`: the film's ice on the AERIUS level-3 grid (when each point freezes and thaws, the ice limit, the
  meltwater lakes and when each point goes under) and the notes the run flows with, built by
  `tools/ice/build_fields.py`
- `hebrides.mp3`: 6:24 to 8:50 of The Hebrides (Musopen Symphony Orchestra, 2012, public domain), from
  [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Mendelssohn_-_Hebrides_Overture,_Op._26_%28Musopen_Symphony%29.flac)
- `thumb.jpg`: the film's thumbnail for the end card

The build packs these into `dist/ice-0.js` to `dist/ice-5.js`, next to `easter.js`. The module loads them with script
tags from the folder `easter.js` came from: Nexus sends no CORS headers, so `fetch` cannot read them. The release
workflow uploads everything in `dist/`.

The film project is not public, so `fields.bin` is kept here as built. To rebuild it after the film changes, run this
(it only reads the film project). The switches and the tree are the film's v10h release:

```
ICE_LOOK=15 ICE_CAM=2 ICE_CODA=1 ICE_WORKS=1 ICE_BREAK=2 ICE_V9=3 ICE_V10=6 ICE_CREDITS=2 \
  ~/gitRepos/snowman-movie/.venv/bin/python tools/ice/export_film.py \
  ~/gitRepos/snowman-movie/worktrees/kit-v10h/films/proto_ice_age tools/ice/cache/film_ice.npz
~/gitRepos/snowman-movie/.venv/bin/python tools/ice/build_fields.py tools/ice/cache/film_ice.npz \
  easter/assets/ice/fields.bin ~/gitRepos/snowman-movie/films/proto_ice_age/music_events.json \
  easter/assets/ice/hebrides.mp3
```

### OpenLayers in the example

The example page uses the OpenLayers build the calculator serves (6.14.1, from the `org.webjars:openlayers` webjar).
`dev/serve.sh` fetches it with `dev/webjars.sh` and the gateway serves it at `/webjars`.
