import assert from 'node:assert/strict';
import test from 'node:test';

const now = '2026-12-10T12:00:00.000Z';
const start = { hp: 10, mana: 0, emptyGlass: 0 };

async function fresh() {
  const domain = await import('../js/game.js');
  return { ...domain, game: domain.startGame('first-game', now) };
}

test('starts with the initial state and a single start event', async () => {
  const { game } = await fresh();
  assert.deepEqual(game.state, start);
  assert.deepEqual(game.record, {
    schemaVersion: 1, gameId: 'first-game',
    events: [{ id: 1, timestamp: now, type: 'GAME_STARTED', before: null, after: start, delta: {} }],
  });
});

test('adjustments are independent, allow HP above ten and stop at zero', async () => {
  const { game, applyAction } = await fresh();
  assert.equal(applyAction(game, { type: 'MANA_CHANGED', step: -1 }, now), game);
  const healed = applyAction(game, { type: 'HEALTH_CHANGED', step: 1 }, now);
  assert.deepEqual(healed.state, { ...start, hp: 11 });
  let injured = game;
  for (let i = 0; i < 10; i++) {
    injured = applyAction(injured, { type: 'HEALTH_CHANGED', step: -1 }, now);
  }
  assert.deepEqual(injured.state, { ...start, hp: 0 });
  assert.equal(applyAction(injured, { type: 'HEALTH_CHANGED', step: -1 }, now), injured);
  const mana = applyAction(injured, { type: 'MANA_CHANGED', step: 1 }, now);
  assert.deepEqual(mana.state, { hp: 0, mana: 1, emptyGlass: 0 });
  for (const invalid of [2, 0.5, '1', NaN]) {
    assert.throws(() => applyAction(game, { type: 'HEALTH_CHANGED', step: invalid }, now), RangeError);
  }
});

test('glass preview is pure and confirmation appends one event including for zero Mana', async () => {
  const { game, GLASS_DEFAULT, previewGlass, applyAction } = await fresh();
  assert.equal(GLASS_DEFAULT, 3);
  for (const amount of [0, 10]) {
    assert.equal(previewGlass(game.state, amount), amount);
    const next = applyAction(game, { type: 'GLASS_FINISHED', mana: amount }, now);
    assert.equal(next.record.events.length, 2);
    assert.deepEqual(next.record.events[1], {
      id: 2, timestamp: now, type: 'GLASS_FINISHED', before: start,
      after: { hp: 10, mana: amount, emptyGlass: 1 },
      delta: amount ? { mana: amount, emptyGlass: 1 } : { emptyGlass: 1 },
    });
  }
  assert.deepEqual(game.state, start);
  assert.equal(game.record.events.length, 1);
  for (const amount of [-1, 11, 1.1, '3']) {
    assert.throws(() => previewGlass(game.state, amount), RangeError);
  }
});

test('rejects overflow for adjustments and atomic glass events', async () => {
  const { game, applyAction, previewGlass } = await fresh();
  const state = { hp: Number.MAX_SAFE_INTEGER, mana: Number.MAX_SAFE_INTEGER, emptyGlass: Number.MAX_SAFE_INTEGER };
  const limit = { ...game, state };
  assert.throws(() => applyAction(limit, { type: 'HEALTH_CHANGED', step: 1 }, now), RangeError);
  assert.throws(() => applyAction(limit, { type: 'MANA_CHANGED', step: 1 }, now), RangeError);
  assert.throws(() => previewGlass(state, 1), RangeError);
  assert.throws(() => applyAction(limit, { type: 'GLASS_FINISHED', mana: 0 }, now), RangeError);
});

test('multi-undo survives restore, preserves originals and handles new actions', async () => {
  const { game, applyAction, restoreGame, formatHistory } = await fresh();
  const damage = applyAction(game, { type: 'HEALTH_CHANGED', step: -1 }, now);
  const olderTime = '2026-12-10T11:00:00.000Z';
  const glass = applyAction(damage, { type: 'GLASS_FINISHED', mana: 4 }, olderTime);
  const restored = restoreGame(JSON.parse(JSON.stringify(glass.record)));
  assert.deepEqual(restored.state, glass.state);
  const undoGlass = applyAction(restored, { type: 'ACTION_UNDONE' }, now);
  assert.deepEqual(undoGlass.state, damage.state);
  assert.equal(undoGlass.record.events.at(-1).targetEventId, 3);
  assert.deepEqual(undoGlass.record.events.at(-1).delta, { mana: -4, emptyGlass: -1 });
  assert.deepEqual(undoGlass.record.events.slice(0, 3), glass.record.events);
  const mana = applyAction(undoGlass, { type: 'MANA_CHANGED', step: 1 }, now);
  const undoMana = applyAction(mana, { type: 'ACTION_UNDONE' }, now);
  const undoDamage = applyAction(undoMana, { type: 'ACTION_UNDONE' }, now);
  assert.deepEqual(undoDamage.state, start);
  assert.deepEqual([...undoDamage.undone], [3, 5, 2]);
  assert.equal(undoDamage.record.events.length, 7);
  assert.equal(applyAction(undoDamage, { type: 'ACTION_UNDONE' }, now), undoDamage);
  assert.deepEqual(restoreGame(undoDamage.record).state, start);
  assert.match(formatHistory(undoDamage), /#3.*Undo แล้ว/);
  assert.match(formatHistory(undoDamage), /Undo #3/);
});

test('restore rejects corrupt schema, sequence, timestamps, deltas, snapshots and Undo targets', async () => {
  const { game, applyAction, restoreGame } = await fresh();
  const damage = applyAction(game, { type: 'HEALTH_CHANGED', step: -1 }, now);
  const record = applyAction(damage, { type: 'ACTION_UNDONE' }, now).record;
  for (const corrupt of [
    (r) => { r.schemaVersion = 2; },
    (r) => { r.gameId = ''; },
    (r) => { r.events.shift(); },
    (r) => { r.events[1].id = 4; },
    (r) => { r.events[1].timestamp = '2026-12-10'; },
    (r) => { r.events[1].before.hp = 11; },
    (r) => { r.events[1].after.mana = 1; },
    (r) => { r.events[1].delta.hp = 1; },
    (r) => { r.events[2].targetEventId = 1; },
  ]) {
    const invalid = JSON.parse(JSON.stringify(record));
    corrupt(invalid);
    assert.throws(() => restoreGame(invalid));
  }
});
