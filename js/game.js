export const GLASS_DEFAULT = 3;
export const GLASS_MAX = 10;

const INITIAL = Object.freeze({ hp: 10, mana: 0, emptyGlass: 0 });
const RESOURCE = { HEALTH_CHANGED: 'hp', MANA_CHANGED: 'mana' };
const LABEL = { hp: 'HP', mana: 'Mana', emptyGlass: 'แก้ว' };

function bounded(value) {
  if (!Number.isSafeInteger(value) || value < 0) throw new RangeError('Resource limit');
  return value;
}

export function previewGlass(state, mana) {
  if (!Number.isInteger(mana) || mana < 0 || mana > GLASS_MAX) {
    throw new RangeError('Glass Mana out of range');
  }
  return bounded(state.mana + mana);
}

function transition(before, action, target) {
  switch (action.type) {
    case 'GAME_STARTED':
      if (before === null) return INITIAL;
      break;
    case 'HEALTH_CHANGED':
    case 'MANA_CHANGED': {
      if (action.step !== 1 && action.step !== -1) throw new RangeError('Invalid step');
      const resource = RESOURCE[action.type];
      if (action.step === -1 && before[resource] === 0) return before;
      return { ...before, [resource]: bounded(before[resource] + action.step) };
    }
    case 'GLASS_FINISHED':
      return {
        ...before,
        mana: previewGlass(before, action.mana),
        emptyGlass: bounded(before.emptyGlass + 1),
      };
    case 'ACTION_UNDONE':
      return target ? target.before : before;
  }
  throw new TypeError('Invalid game action');
}

function changedValues(before, after) {
  const delta = {};
  if (before) {
    for (const key of Object.keys(INITIAL)) {
      if (before[key] !== after[key]) delta[key] = after[key] - before[key];
    }
  }
  return delta;
}

function makeEvent(id, timestamp, type, before, after, target) {
  const event = { id, timestamp, type, before, after, delta: changedValues(before, after) };
  if (type === 'ACTION_UNDONE') event.targetEventId = target.id;
  return event;
}

export function startGame(gameId, timestamp) {
  const start = makeEvent(1, timestamp, 'GAME_STARTED', null, INITIAL);
  return {
    record: { schemaVersion: 1, gameId, events: [start] },
    state: INITIAL,
    undoStack: [],
    undone: new Set(),
  };
}

export function applyAction(game, action, timestamp) {
  const { record, state, undone, undoStack } = game;
  const target = undoStack.at(-1);
  const after = transition(state, action, target);
  if (after === state) return game;
  const event = makeEvent(record.events.length + 1, timestamp, action.type, state, after, target);
  return {
    record: { ...record, events: [...record.events, event] },
    state: after,
    undoStack: event.type === 'ACTION_UNDONE' ? undoStack.slice(0, -1) : [...undoStack, event],
    undone: event.type === 'ACTION_UNDONE' ? new Set([...undone, target.id]) : undone,
  };
}

function sameFields(value, expected) {
  if (expected === null) return value === null;
  return value && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).length === Object.keys(expected).length
    && Object.keys(expected).every((key) => Object.hasOwn(value, key) && value[key] === expected[key]);
}

export function restoreGame(record) {
  if (record?.schemaVersion !== 1 || typeof record.gameId !== 'string' || !record.gameId.trim()
      || !Array.isArray(record.events) || !record.events.length) {
    throw new TypeError('Invalid or unsupported game record');
  }

  let state = null;
  const undoStack = [];
  const undone = new Set();
  for (const [index, event] of record.events.entries()) {
    if (!event || event.id !== index + 1 || typeof event.timestamp !== 'string'
        || new Date(event.timestamp).toISOString() !== event.timestamp
        || !sameFields(event.before, state)
        || (index === 0) !== (event.type === 'GAME_STARTED')) {
      throw new TypeError('Invalid event sequence');
    }

    const target = undoStack.at(-1);
    const action = {
      type: event.type,
      step: event.delta?.[RESOURCE[event.type]],
      mana: event.delta?.mana ?? 0,
    };
    const after = transition(state, action, target);
    if (after === state || !sameFields(event.after, after)
        || !sameFields(event.delta, changedValues(state, after))) {
      throw new TypeError('Invalid event transition');
    }

    if (event.type === 'ACTION_UNDONE') {
      if (event.targetEventId !== target.id) throw new TypeError('Invalid Undo target');
      undoStack.pop();
      undone.add(target.id);
    } else {
      if (Object.hasOwn(event, 'targetEventId')) throw new TypeError('Unexpected Undo target');
      if (index > 0) undoStack.push(event);
    }
    state = after;
  }
  return { record, state, undoStack, undone };
}

export function actionLabel(event) {
  switch (event.type) {
    case 'GAME_STARTED': return 'เริ่มเกม';
    case 'HEALTH_CHANGED': return 'ปรับ HP';
    case 'MANA_CHANGED': return 'ปรับ Mana';
    case 'GLASS_FINISHED': return 'ยืนยันแก้วหมด';
    case 'ACTION_UNDONE': return 'Undo #' + event.targetEventId;
  }
}

export function deltaLabel(event) {
  return Object.entries(event.delta)
    .map(([key, value]) => LABEL[key] + ' ' + (value > 0 ? '+' : '−') + Math.abs(value))
    .join(' · ');
}

export function snapshotLabel(state) {
  if (!state) return '—';
  return Object.entries(LABEL).map(([key, label]) => label + ' ' + state[key]).join(' · ');
}

export function formatHistory(game) {
  const lines = ['Not Enough Mana', 'เกม ' + game.record.gameId];
  for (const event of [...game.record.events].reverse()) {
    const undone = game.undone.has(event.id) ? ' · Undo แล้ว' : '';
    const delta = deltaLabel(event);
    lines.push(
      '#' + event.id + ' · ' + new Date(event.timestamp).toLocaleString('th-TH') + ' · '
        + actionLabel(event) + (delta ? ' · ' + delta : '') + undone,
      '  ' + snapshotLabel(event.before) + ' → ' + snapshotLabel(event.after),
    );
  }
  return lines.join('\n');
}
