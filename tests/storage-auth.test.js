import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash, webcrypto } from 'node:crypto';

const date = '2026-12-10T12:00:00.000Z';
const damage = { type: 'HEALTH_CHANGED', step: -1 };

class MemoryStorage {
  values = new Map();
  readError = null;
  writeError = null;
  writes = 0;
  getItem(key) {
    if (this.readError) throw this.readError;
    return this.values.get(key) ?? null;
  }
  setItem(key, value) {
    if (this.writeError) throw this.writeError;
    this.writes++;
    this.values.set(key, value);
  }
  removeItem(key) {
    if (this.writeError) throw this.writeError;
    this.values.delete(key);
  }
}

async function modules() {
  return {
    ...(await import('../js/storage.js')),
    ...(await import('../js/game.js')),
    ...(await import('../js/auth.js')),
  };
}

test('validates UTF-8 via Web Crypto, preserves leading zeroes and checks the production digest', async () => {
  const { verifyCode } = await modules();
  const synthetic = '0ตัวอย่าง🔮';
  const hash = createHash('sha256').update(synthetic).digest('hex');
  assert.equal(await verifyCode(synthetic, webcrypto.subtle, hash), true);
  assert.equal(await verifyCode(synthetic.slice(1), webcrypto.subtle, hash), false);
  assert.equal(await verifyCode(synthetic, webcrypto.subtle), false);
  await assert.rejects(verifyCode(synthetic, {}));
  const { buffer } = Uint8Array.from(Buffer.from(
    'd8489eb349d20611c56b964ec574a34cd6fb79ea1f127ad6f519767f3d0e0049', 'hex',
  ));
  assert.equal(await verifyCode(synthetic, { digest: async () => buffer }), true);
});

test('unlock and lock persist separately from game records and settings', async () => {
  const { rememberUnlock, isUnlocked, lockApp, GAME_KEY, SETTINGS_KEY } = await modules();
  const storage = new MemoryStorage();
  assert.equal(isUnlocked(storage), false);
  storage.setItem(GAME_KEY, 'game data');
  storage.setItem(SETTINGS_KEY, 'settings data');
  rememberUnlock(storage);
  assert.equal(isUnlocked(storage), true);
  lockApp(storage);
  assert.equal(isUnlocked(storage), false);
  assert.equal(storage.getItem(GAME_KEY), 'game data');
  assert.equal(storage.getItem(SETTINGS_KEY), 'settings data');
});

test('missing starts once, one write commits each change, and failed saves preserve the record', async () => {
  const { loadGame, saveGame, startGame, applyAction, GAME_KEY } = await modules();
  const storage = new MemoryStorage();
  const create = () => startGame('first-game', date);
  const initial = loadGame(storage, create);
  assert.equal(storage.writes, 1);
  const next = applyAction(initial.game, damage, date);
  const saved = saveGame(storage, initial, next);
  assert.equal(storage.writes, 2);
  assert.deepEqual(loadGame(storage, create).game.record, saved.game.record);
  const quota = new DOMException('Full', 'QuotaExceededError');
  storage.writeError = quota;
  assert.throws(() => saveGame(storage, saved, applyAction(saved.game, damage, date)), { cause: quota });
  assert.equal(storage.getItem(GAME_KEY), saved.raw);
  assert.equal(saved.game.state.hp, 9);
});

test('corrupt and unreadable game records are preserved for recovery', async () => {
  const { loadGame, saveGame, startGame, GAME_KEY } = await modules();
  const storage = new MemoryStorage();
  const create = () => startGame('replacement', date);
  for (const raw of ['', '{broken', '{"schemaVersion":2}']) {
    storage.setItem(GAME_KEY, raw);
    const corrupt = loadGame(storage, create);
    assert.equal(corrupt.game, null);
    assert.equal(corrupt.raw, raw);
    assert.ok(corrupt.error);
    assert.equal(storage.getItem(GAME_KEY), raw);
    assert.equal(saveGame(storage, corrupt, create(), { reset: true }).game.record.gameId, 'replacement');
  }
  const writes = storage.writes;
  storage.readError = new Error('blocked');
  const unreadable = loadGame(storage, create);
  assert.equal(unreadable.game, null);
  assert.equal(unreadable.raw, undefined);
  assert.ok(unreadable.error);
  assert.equal(storage.writes, writes);
  storage.readError = null;
  assert.throws(() => saveGame(storage, unreadable, create(), { reset: true }), { code: 'conflict' });
});

test('stale actions and stale confirmed reset never overwrite a newer record', async () => {
  const { loadGame, saveGame, startGame, applyAction, rememberUnlock, isUnlocked, SETTINGS_KEY } = await modules();
  const storage = new MemoryStorage();
  rememberUnlock(storage);
  storage.setItem(SETTINGS_KEY, 'saved');
  const initial = loadGame(storage, () => startGame('old', date));
  const damaged = applyAction(initial.game, damage, date);
  const latest = saveGame(storage, initial, damaged);
  const replacement = startGame('new', date);
  assert.throws(() => saveGame(storage, initial, damaged), { code: 'conflict' });
  assert.throws(() => saveGame(storage, initial, replacement, { reset: true }), { code: 'conflict' });
  const reset = saveGame(storage, latest, replacement, { reset: true });
  assert.equal(reset.game.record.gameId, 'new');
  assert.equal(reset.game.record.events.length, 1);
  assert.equal(isUnlocked(storage), true);
  assert.equal(storage.getItem(SETTINGS_KEY), 'saved');
});

test('failed initial write and blocked auth never become successful state', async () => {
  const { loadGame, startGame, isUnlocked, rememberUnlock, lockApp } = await modules();
  const storage = new MemoryStorage();
  storage.writeError = new DOMException('Full', 'QuotaExceededError');
  const initial = loadGame(storage, () => startGame('game', date));
  assert.equal(initial.game, null);
  assert.equal(initial.raw, null);
  assert.equal(initial.error.code, 'quota');
  assert.throws(() => rememberUnlock(storage));
  assert.equal(isUnlocked(storage), false);
  storage.writeError = null;
  rememberUnlock(storage);
  storage.writeError = new Error('blocked');
  assert.throws(() => lockApp(storage));
  assert.equal(isUnlocked(storage), true);
});

test('settings use the original theme by default and preserve existing wake preferences', async () => {
  const { readSettings, SETTINGS_KEY } = await modules();
  const storage = new MemoryStorage();
  assert.deepEqual(readSettings(storage), { wake: false, theme: 'original' });
  storage.setItem(SETTINGS_KEY, 'wake-on');
  assert.deepEqual(readSettings(storage), { wake: true, theme: 'original' });
  storage.setItem(SETTINGS_KEY, 'wake-off');
  assert.deepEqual(readSettings(storage), { wake: false, theme: 'original' });
  storage.setItem(SETTINGS_KEY, '{"wake":true,"theme":"unknown"}');
  assert.deepEqual(readSettings(storage), { wake: true, theme: 'original' });
});

test('theme and wake can be changed independently and a failed save keeps both preferences', async () => {
  const { readSettings, saveSettings, SETTINGS_KEY } = await modules();
  const storage = new MemoryStorage();
  storage.setItem(SETTINGS_KEY, 'wake-on');
  for (const theme of ['dnd', 'dark', 'pastel', 'original']) {
    assert.deepEqual(saveSettings(storage, { theme }), { wake: true, theme });
    assert.deepEqual(readSettings(storage), { wake: true, theme });
  }
  saveSettings(storage, { theme: 'pastel' });
  assert.deepEqual(saveSettings(storage, { wake: false }), { wake: false, theme: 'pastel' });
  storage.writeError = new DOMException('Full', 'QuotaExceededError');
  assert.throws(() => saveSettings(storage, { theme: 'dark' }), { name: 'QuotaExceededError' });
  assert.deepEqual(readSettings(storage), { wake: false, theme: 'pastel' });
});
