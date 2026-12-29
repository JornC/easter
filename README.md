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
