// The page of orbit comes from a small web server on this PC: the YouTube player only works on a real web address.
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const CONTENT_TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.jpg': 'image/jpeg' };
// The pictures of the games sit in a folder of their own.
const GAME_PICTURE = /^\/games\/[a-z0-9-]+\.jpg$/;

// packageFiles: files from packages that the page may load, by the name it asks for.
function createStaticServer({ rendererDir, packageFiles = {} }) {
  return http.createServer((req, res) => {
    const requested = req.url.split('?')[0];
    const name = requested === '/' ? 'index.html' : path.basename(requested);
    const file = GAME_PICTURE.test(requested) ? path.join(rendererDir, 'games', name) : packageFiles[name] || path.join(rendererDir, name);
    fs.readFile(file, (error, data) => {
      if (error) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'Content-Type': CONTENT_TYPES[path.extname(name)] || 'application/octet-stream' });
      res.end(data);
    });
  });
}

module.exports = { createStaticServer };
