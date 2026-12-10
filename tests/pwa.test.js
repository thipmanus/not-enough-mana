import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const root = new URL('../', import.meta.url);
const scope = 'https://example.test/not-enough-mana/';
const prefix = 'nem-assets:' + scope + ':';

test('manifest paths resolve at a project subpath and all PNGs have the declared sizes', async () => {
  const manifest = JSON.parse(await readFile(new URL('manifest.webmanifest', root), 'utf8'));
  assert.equal(manifest.name, 'Not Enough Mana');
  assert.equal(manifest.short_name, 'Mana');
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.orientation, 'portrait');
  for (const path of [manifest.id, manifest.start_url, manifest.scope]) {
    assert.equal(new URL(path, scope).href, scope);
  }
  assert.deepEqual(manifest.icons.map(({ sizes, purpose }) => [sizes, purpose]), [
    ['192x192', 'any'], ['512x512', 'any'], ['512x512', 'maskable'],
  ]);
  for (const { src, sizes } of [...manifest.icons, { src: './icons/apple-touch-icon.png', sizes: '180x180' }]) {
    assert.ok(new URL(src, scope).href.startsWith(scope));
    const file = await readFile(new URL(src, root));
    assert.equal(file.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    assert.equal(file.readUInt32BE(16) + 'x' + file.readUInt32BE(20), sizes);
  }
});

async function workerHarness() {
  const listeners = new Map();
  const keys = new Set([prefix + 'older', 'other-app-cache', 'nem-assets:https://example.test/elsewhere/:v1']);
  const cached = new Map();
  let skipped = 0;
  let claimed = 0;
  const cache = {
    addAll: async (requests) => {
      for (const request of requests) {
        const relative = request.url.slice(scope.length);
        cached.set(request.url, await readFile(new URL(relative, root)));
      }
    },
    match: async (url) => cached.get(url),
  };
  runInNewContext(await readFile(new URL('sw.js', root), 'utf8'), {
    URL, Request,
    fetch: () => { throw new Error('Offline'); },
    caches: {
      open: async (key) => { keys.add(key); return cache; },
      keys: async () => [...keys],
      delete: async (key) => keys.delete(key),
    },
    self: {
      registration: { scope },
      addEventListener: (type, listener) => listeners.set(type, listener),
      clients: { claim: async () => { claimed++; } },
      skipWaiting: async () => { skipped++; },
    },
  });
  function dispatch(type, event = {}) {
    let promise;
    const handle = (result) => { promise = result; };
    listeners.get(type)({ ...event, waitUntil: handle, respondWith: handle });
    return promise;
  }
  return { dispatch, keys, cached, counts: () => ({ skipped, claimed }) };
}

test('precache covers the entire offline shell and avoids forcing update activation', async () => {
  const { dispatch, keys, cached, counts } = await workerHarness();
  await dispatch('install');
  assert.deepEqual(counts(), { skipped: 0, claimed: 0 });
  const assets = [
    'index.html', 'manifest.webmanifest', 'css/styles.css', 'js/app.js', 'js/auth.js',
    'js/game.js', 'js/pwa.js', 'js/storage.js', 'icons/apple-touch-icon.png',
    'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png',
  ];
  for (const asset of assets) assert.ok(cached.has(scope + asset), asset);
  await dispatch('message', { data: { type: 'UNRELATED' } });
  assert.equal(counts().skipped, 0);
  await dispatch('message', { data: { type: 'ACTIVATE_UPDATE' } });
  assert.equal(counts().skipped, 1);
  await dispatch('activate');
  assert.equal(counts().claimed, 1);
  assert.equal(keys.has(prefix + 'older'), false);
  assert.deepEqual([...keys].filter((key) => !key.startsWith(prefix)), [
    'other-app-cache', 'nem-assets:https://example.test/elsewhere/:v1',
  ]);
});

test('offline navigation and assets work from the project scope without swallowing other routes', async () => {
  const { dispatch, cached } = await workerHarness();
  await dispatch('install');
  for (const path of ['', '?source=shortcut', 'index.html']) {
    const request = { method: 'GET', url: scope + path, mode: 'navigate' };
    assert.equal(await dispatch('fetch', { request }), cached.get(scope + 'index.html'));
  }
  assert.equal(await dispatch('fetch', {
    request: { method: 'GET', url: scope + 'js/auth.js', mode: 'cors' },
  }), cached.get(scope + 'js/auth.js'));
  assert.equal(dispatch('fetch', {
    request: { method: 'GET', url: 'https://example.test/other/', mode: 'navigate' },
  }), undefined);
});
