import {
  actionLabel, applyAction, deltaLabel, formatHistory, GLASS_DEFAULT, GLASS_MAX,
  previewGlass, snapshotLabel, startGame,
} from './game.js';
import {
  AUTH_KEY, browserStorage, DEFAULT_SETTINGS, GAME_KEY, loadGame, readSettings, saveGame,
  saveSettings, SETTINGS_KEY,
} from './storage.js';
import { isUnlocked, lockApp, rememberUnlock, verifyCode } from './auth.js';
import { setupPwa, setupWakeLock } from './pwa.js';

const el = (id) => document.getElementById(id);
const gate = el('gate');
const tracker = el('tracker');
const settings = el('settings');
const themeOptions = el('theme-options');
const themeMeta = document.querySelector('meta[name="theme-color"]');
const code = el('access-code');
const showCode = el('show-code');
const slider = el('glass-mana');
const glassConfirm = el('glass-confirm');
const glassLock = el('glass-lock');
const history = el('history');
const clearDialog = el('clear-dialog');
const resourceButtons = [...tracker.querySelectorAll('[data-resource]')];
const counters = { hp: el('hp-value'), mana: el('mana-value'), emptyGlass: el('glass-value') };
const localTime = new Intl.DateTimeFormat('th-TH', { dateStyle: 'short', timeStyle: 'medium' });
const wake = setupWakeLock(el('wake-status'));
const GLASS_GUARD_MS = 500;

let current;
let renderedGame;
let clearTarget;
let lastGlass = -Infinity;
let glassTimer;
let glassLocked = false;
let activeSettings = DEFAULT_SETTINGS;
let persistRequested = false;

function message(id, text = '') {
  const node = el(id);
  node.textContent = text;
  node.hidden = !text;
}

function gameError(error) {
  const messages = {
    read: 'อ่านข้อมูลเกมจากพื้นที่จัดเก็บไม่ได้ ข้อมูลเดิมยังไม่ได้ถูกล้าง',
    write: 'บันทึกข้อมูลเกมไม่ได้ ลองอีกครั้ง',
    quota: 'พื้นที่จัดเก็บเต็ม บันทึกข้อมูลเกมไม่ได้',
    corrupt: 'ข้อมูลเกมเสียหายหรือเป็นเวอร์ชันที่แอปไม่รองรับ ดาวน์โหลดข้อมูลดิบได้ก่อนล้างเกม',
    conflict: 'เกมเปลี่ยนในอีกแท็บ โหลดข้อมูลล่าสุดแล้ว กรุณาลองอีกครั้ง',
  };
  if (error instanceof RangeError) return 'ค่าจะเกินขีดจำกัดที่บันทึกได้';
  return messages[error?.code] ?? 'ดำเนินการกับข้อมูลเกมไม่ได้ ลองอีกครั้ง';
}

function newGame() {
  return startGame(crypto.randomUUID(), new Date().toISOString());
}

function showPassword(visible) {
  code.type = visible ? 'text' : 'password';
  showCode.textContent = visible ? 'ซ่อน' : 'แสดง';
  showCode.setAttribute('aria-pressed', String(visible));
}

function renderSettings() {
  const root = document.documentElement;
  if (root.dataset.theme !== activeSettings.theme) {
    root.dataset.theme = activeSettings.theme;
    themeMeta.content = getComputedStyle(root).getPropertyValue('--canvas').trim();
  }
  for (const input of themeOptions.querySelectorAll('input')) {
    input.checked = input.value === activeSettings.theme;
  }
  el('wake').checked = activeSettings.wake;
  wake(!tracker.hidden && activeSettings.wake);
}

function syncSettings() {
  try {
    activeSettings = readSettings(browserStorage);
    message('settings-error');
  } catch {
    message('settings-error', 'อ่านการตั้งค่าไม่ได้');
  }
  renderSettings();
}

function changeSettings(changes) {
  try {
    activeSettings = saveSettings(browserStorage, changes);
    message('settings-error');
  } catch {
    message('settings-error', 'บันทึกการตั้งค่าไม่ได้');
  }
  renderSettings();
}

function resetSlider() {
  slider.value = GLASS_DEFAULT;
  glassLocked = false;
  lastGlass = -Infinity;
  clearTimeout(glassTimer);
}

function showLocked(moveFocus = false) {
  if (clearDialog.open) clearDialog.close('cancel');
  tracker.hidden = true;
  gate.hidden = false;
  settings.hidden = true;
  settings.open = false;
  current = undefined;
  renderHistory(null);
  wake(false);
  code.value = '';
  showPassword(false);
  if (moveFocus) code.focus();
}

function loadLatest() {
  const previous = current;
  current = loadGame(browserStorage, newGame);
  // Another tab may initialize the missing record between the read and the attempted save.
  if (current.error?.code === 'conflict') current = loadGame(browserStorage, newGame);
  if (previous?.game?.record.gameId !== current.game?.record.gameId) resetSlider();
  if (clearDialog.open && clearTarget?.raw !== current.raw) {
    clearDialog.close('cancel');
    message('game-status', 'เกมเปลี่ยนในอีกแท็บ กรุณาตรวจข้อมูลล่าสุดและยืนยันล้างเกมอีกครั้ง');
  }
  message('game-error', current.error ? gameError(current.error) : '');
  renderGame();
}

function showTracker(moveFocus = false) {
  gate.hidden = true;
  tracker.hidden = false;
  settings.hidden = false;
  message('auth-message');
  message('game-status');
  message('history-status');
  code.value = '';
  showPassword(false);
  syncSettings();
  loadLatest();
  if (!persistRequested) {
    persistRequested = true;
    navigator.storage?.persist?.().catch(() => {});
  }
  if (moveFocus) el('tracker-title').focus();
}

function syncAuth() {
  try {
    if (isUnlocked(browserStorage)) {
      if (tracker.hidden) showTracker();
    } else if (gate.hidden) {
      showLocked(true);
    }
  } catch {
    if (gate.hidden) showLocked(true);
    message('auth-message', 'เปิดพื้นที่จัดเก็บไม่ได้ ตรวจการตั้งค่าเบราว์เซอร์แล้วลองใหม่');
  }
}

function renderHistory(game) {
  const previousEvents = renderedGame?.record.events ?? [];
  const events = game?.record.events ?? [];
  const canPrepend = game && renderedGame?.record.gameId === game.record.gameId
    && events.length >= previousEvents.length && events[previousEvents.length - 1] === previousEvents.at(-1);
  if (!canPrepend) {
    history.replaceChildren();
    history.scrollTop = 0;
  }

  for (const event of events.slice(canPrepend ? previousEvents.length : 0)) {
    const row = el('history-entry').content.firstElementChild.cloneNode(true);
    row.id = 'event-' + event.id;
    row.value = event.id;
    row.querySelector('.sequence').textContent = '#' + event.id;
    const time = row.querySelector('time');
    time.dateTime = event.timestamp;
    time.textContent = localTime.format(new Date(event.timestamp));
    row.querySelector('strong').textContent = actionLabel(event);
    row.querySelector('.event-delta').textContent = deltaLabel(event);
    const snapshots = row.querySelector('.snapshots');
    snapshots.toggleAttribute('data-has-before', event.before !== null);
    snapshots.querySelector('.snapshot-before').textContent = snapshotLabel(event.before);
    snapshots.querySelector('.snapshot-after').textContent = '→ ' + snapshotLabel(event.after);
    row.querySelector('.undone').hidden = !game.undone.has(event.id);
    history.prepend(row);
    if (canPrepend && event.type === 'ACTION_UNDONE') {
      el('event-' + event.targetEventId).querySelector('.undone').hidden = false;
    }
  }
  renderedGame = game;
}

function renderGlass() {
  const game = current?.game;
  if (!game) return;
  const amount = slider.valueAsNumber;
  el('glass-choice').textContent = '+' + amount;
  slider.disabled = glassLocked;
  el('glass-less').disabled = glassLocked || amount === 0;
  el('glass-more').disabled = glassLocked || amount === GLASS_MAX;
  glassLock.setAttribute('aria-pressed', String(glassLocked));
  const canConfirm = performance.now() - lastGlass >= GLASS_GUARD_MS;
  glassConfirm.setAttribute('aria-disabled', String(!canConfirm));
  try {
    const after = previewGlass(game.state, amount);
    el('glass-preview').textContent = 'Mana ' + game.state.mana + ' → ' + after;
  } catch {
    el('glass-preview').textContent = 'Mana จะเกินขีดจำกัดที่บันทึกได้';
  }
}

function renderGame() {
  const game = current?.game;
  el('game-controls').hidden = !game;
  el('recovery').hidden = Boolean(game);
  el('raw-export').hidden = typeof current?.raw !== 'string' || Boolean(game);
  renderHistory(game);
  if (!game) return;

  for (const [key, node] of Object.entries(counters)) {
    const value = String(game.state[key]);
    node.textContent = value;
    node.toggleAttribute('data-wide', value.length > 5);
  }
  for (const button of resourceButtons) {
    button.disabled = button.dataset.step === '-1' && game.state[button.dataset.resource] === 0;
  }
  el('undo').disabled = game.undoStack.length === 0;
  renderGlass();
}

function perform(action) {
  if (!current?.game) return false;
  try {
    const next = applyAction(current.game, action, new Date().toISOString());
    if (next === current.game) return false;
    current = saveGame(browserStorage, current, next);
    message('game-error');
    message('game-status');
    message('history-status');
    renderGame();
    return true;
  } catch (error) {
    if (error.code === 'conflict') loadLatest();
    if (!current?.error) message('game-error', gameError(error));
    return false;
  }
}

function download(content, filename, type) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

showCode.addEventListener('click', () => showPassword(code.type === 'password'));
code.addEventListener('input', () => {
  code.removeAttribute('aria-invalid');
  message('auth-message');
});

el('unlock-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const unlock = el('unlock');
  if (unlock.disabled) return;
  unlock.disabled = true;
  try {
    if (!await verifyCode(code.value)) {
      code.setAttribute('aria-invalid', 'true');
      message('auth-message', 'Access Code ไม่ถูกต้อง');
      code.focus();
      return;
    }
    try {
      rememberUnlock(browserStorage);
    } catch {
      message('auth-message', 'บันทึกการปลดล็อกไม่ได้ ตรวจพื้นที่จัดเก็บแล้วลองใหม่');
      return;
    }
    showTracker(true);
  } catch {
    message('auth-message', 'ตรวจ Access Code ไม่ได้ เปิดแอปผ่าน HTTPS หรือ localhost');
  } finally {
    unlock.disabled = false;
  }
});

el('lock').addEventListener('click', () => {
  try {
    lockApp(browserStorage);
    message('auth-message');
    showLocked(true);
  } catch {
    settings.open = false;
    message('game-error', 'ล็อกแอปไม่ได้ เพราะล้างสถานะการปลดล็อกไม่สำเร็จ');
  }
});

el('wake').addEventListener('change', (event) => changeSettings({ wake: event.target.checked }));
themeOptions.addEventListener('change', (event) => changeSettings({ theme: event.target.value }));
document.addEventListener('click', (event) => {
  if (settings.open && !settings.contains(event.target)) settings.open = false;
});
settings.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape' || !settings.open) return;
  settings.open = false;
  settings.querySelector('summary').focus();
});

for (const button of resourceButtons) {
  button.addEventListener('click', () => perform({
    type: button.dataset.resource === 'hp' ? 'HEALTH_CHANGED' : 'MANA_CHANGED',
    step: Number(button.dataset.step),
  }));
}
slider.addEventListener('input', renderGlass);
el('glass-less').addEventListener('click', () => { slider.stepDown(); renderGlass(); });
el('glass-more').addEventListener('click', () => { slider.stepUp(); renderGlass(); });
glassLock.addEventListener('click', () => {
  glassLocked = !glassLocked;
  renderGlass();
});
glassConfirm.addEventListener('click', () => {
  if (performance.now() - lastGlass < GLASS_GUARD_MS) return;
  if (perform({ type: 'GLASS_FINISHED', mana: slider.valueAsNumber })) {
    lastGlass = performance.now();
    slider.value = GLASS_DEFAULT;
    renderGlass();
    glassTimer = setTimeout(renderGlass, GLASS_GUARD_MS);
  }
});

el('undo').addEventListener('click', () => perform({ type: 'ACTION_UNDONE' }));
el('copy').addEventListener('click', async () => {
  const game = current?.game;
  if (!game) return;
  const text = formatHistory(game);
  try {
    await navigator.clipboard.writeText(text);
    message('history-status', 'คัดลอกประวัติแล้ว');
  } catch {
    download(text, 'mana-' + game.record.gameId + '.txt', 'text/plain;charset=utf-8');
    message('history-status', 'ใช้คลิปบอร์ดไม่ได้ จึงดาวน์โหลดเป็นไฟล์ข้อความ');
  }
});
el('export').addEventListener('click', () => {
  const record = current?.game?.record;
  if (record) download(JSON.stringify(record, null, 2), 'mana-' + record.gameId + '.json', 'application/json');
});
el('raw-export').addEventListener('click', () => {
  if (typeof current?.raw === 'string') download(current.raw, 'mana-raw.txt', 'text/plain;charset=utf-8');
});
el('retry').addEventListener('click', loadLatest);
el('clear').addEventListener('click', () => {
  clearTarget = current;
  clearDialog.returnValue = '';
  clearDialog.showModal();
});

clearDialog.querySelector('form').addEventListener('submit', (event) => {
  event.preventDefault();
  const confirmed = event.submitter?.value === 'clear';
  clearDialog.close();
  if (!confirmed || tracker.hidden) return;
  try {
    current = saveGame(browserStorage, clearTarget, newGame(), { reset: true });
    resetSlider();
    message('game-error');
    message('game-status', 'เริ่มเกมใหม่แล้ว');
    message('history-status');
    renderGame();
  } catch (error) {
    if (error.code === 'conflict') {
      loadLatest();
      message('game-status', 'เกมเปลี่ยนในอีกแท็บ กรุณาตรวจข้อมูลล่าสุดและยืนยันล้างเกมอีกครั้ง');
    } else {
      message('game-error', gameError(error));
    }
  }
});

window.addEventListener('storage', (event) => {
  if (event.storageArea !== localStorage) return;
  if (event.key === AUTH_KEY || event.key === null) syncAuth();
  if (event.key === SETTINGS_KEY || event.key === null) syncSettings();
  if (!tracker.hidden && (event.key === GAME_KEY || event.key === null)) loadLatest();
});
window.addEventListener('pageshow', (event) => {
  if (event.persisted) {
    syncSettings();
    syncAuth();
    if (!tracker.hidden) loadLatest();
  }
});

setupPwa();
syncSettings();
syncAuth();
el('unlock').disabled = false;
