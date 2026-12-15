# orbit

Electron party screen: visuals and YouTube clips for what Spotify is playing.

## Layout
- `client/` is the Electron app, including the web server for the phones; its tests are in `client/test/`.
- `server/` is the shared Cloudflare backend for the facts; its tests are in `server/test/`.

## Conventions
- Identifiers, file names, CSS classes, IPC channels, comments and test names are in English.
- Text shown on screen is Dutch.
- CommonJS, 2 spaces, single quotes, semicolons.
- camelCase for variables and functions, UPPER_SNAKE_CASE for constants, kebab-case for files and CSS classes.
- Logic that can be tested without the DOM or network lives in its own module.

## Commands
From the root or from `client/`:
- `npm start` runs the app.
- `npm test` runs the tests.
