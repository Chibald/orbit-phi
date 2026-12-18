const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { createStaticServer } = require('../lib/static-server');

const rendererDir = path.join(__dirname, '..', 'renderer');

async function get(urlPath) {
  const server = createStaticServer({ rendererDir });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const response = await fetch(`http://127.0.0.1:${server.address().port}${urlPath}`);
    return { status: response.status, type: response.headers.get('content-type'), size: (await response.arrayBuffer()).byteLength };
  } finally {
    server.close();
  }
}

test('the page and its scripts are served', async () => {
  assert.strictEqual((await get('/')).status, 200);
  assert.strictEqual((await get('/app.js')).type, 'text/javascript');
});

test('the pictures of the games are served as images', async () => {
  for (const id of ['kurve-phi', 'deadbeat-rally', 'conquest-phi']) {
    const answer = await get(`/games/${id}.jpg`);
    assert.deepStrictEqual([answer.status, answer.type], [200, 'image/jpeg']);
    assert.ok(answer.size > 10000);
  }
});

test('nothing else in that folder or above it is reachable', async () => {
  assert.strictEqual((await get('/games/nope.jpg')).status, 404);
  assert.strictEqual((await get('/games/../../main.js')).status, 404);
  assert.strictEqual((await get('/games/kurve-phi.png')).status, 404);
});
