export function setupPwa() {
  const container = document.getElementById('pwa-actions');
  const install = document.getElementById('install');
  const iosHint = document.getElementById('install-ios');
  const updateBanner = document.getElementById('update-banner');
  const update = document.getElementById('update');
  const updateStatus = document.getElementById('update-status');
  const installStatus = document.getElementById('install-status');
  const connection = document.getElementById('connection');
  const standalone = window.matchMedia('(display-mode: standalone)');
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

  let installPrompt;
  let registration;
  let requestedUpdate = false;
  let changedController = false;
  let offlineReady = false;
  let updateTimeout;

  function render() {
    const installed = standalone.matches || navigator.standalone === true;
    install.hidden = installed || !installPrompt;
    iosHint.hidden = installed || !ios || Boolean(installPrompt);
    updateBanner.hidden = !registration?.waiting && !changedController;
    container.hidden = install.hidden && iosHint.hidden && updateBanner.hidden && installStatus.hidden;
    connection.textContent = 'ข้อมูลในเครื่อง · ' + (offlineReady
      ? (navigator.onLine ? 'พร้อมออฟไลน์' : 'ออฟไลน์')
      : 'ยังไม่พร้อมออฟไลน์');
  }

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    installPrompt = event;
    render();
  });
  window.addEventListener('appinstalled', () => {
    installPrompt = undefined;
    render();
  });
  standalone.addEventListener('change', render);

  install.addEventListener('click', async () => {
    const prompt = installPrompt;
    if (!prompt) return;
    installPrompt = undefined;
    installStatus.hidden = true;
    try {
      await prompt.prompt();
    } catch {
      installStatus.textContent = 'เปิดหน้าติดตั้งไม่ได้ ลองติดตั้งจากเมนูเบราว์เซอร์';
      installStatus.hidden = false;
    }
    render();
  });

  function checkForUpdate() {
    registration?.update().catch(() => {});
  }

  window.addEventListener('online', () => { render(); checkForUpdate(); });
  window.addEventListener('offline', render);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && navigator.onLine) checkForUpdate();
  });
  render();
  if (!('serviceWorker' in navigator)) return;

  const workers = navigator.serviceWorker;
  let controller = workers.controller;
  workers.addEventListener('controllerchange', () => {
    if (controller && workers.controller && controller !== workers.controller) changedController = true;
    controller = workers.controller;
    offlineReady = Boolean(controller);
    clearTimeout(updateTimeout);
    update.disabled = false;
    if (requestedUpdate && workers.controller) {
      window.location.reload();
      return;
    }
    updateStatus.textContent = 'มีอัปเดต (Update available)';
    render();
  });

  update.addEventListener('click', () => {
    if (registration?.waiting) {
      requestedUpdate = true;
      update.disabled = true;
      updateStatus.textContent = 'กำลังเปิดใช้อัปเดต';
      registration.waiting.postMessage({ type: 'ACTIVATE_UPDATE' });
      updateTimeout = setTimeout(() => {
        requestedUpdate = false;
        update.disabled = false;
        updateStatus.textContent = 'เปิดใช้อัปเดตไม่ได้ ลองอีกครั้ง';
        render();
      }, 8000);
    } else if (changedController) {
      window.location.reload();
    }
  });

  workers.register('./sw.js', { updateViaCache: 'none' }).then((result) => {
    registration = result;
    function watch(worker) {
      worker?.addEventListener('statechange', render);
      render();
    }
    registration.addEventListener('updatefound', () => watch(registration.installing));
    watch(registration.installing);
    workers.ready.then(() => {
      offlineReady = true;
      render();
    });
  }).catch(() => render());
}

export function setupWakeLock(status) {
  let enabled = false;
  let sentinel;
  let requesting = false;

  async function reconcile() {
    if (!enabled || document.visibilityState !== 'visible') {
      const previous = sentinel;
      sentinel = undefined;
      previous?.release().catch(() => {});
      status.textContent = enabled ? 'จะเปิดหน้าจอค้างเมื่อกลับเข้าแอป' : '';
      return;
    }
    if (!navigator.wakeLock) {
      status.textContent = 'เบราว์เซอร์นี้ไม่รองรับการเปิดหน้าจอค้าง';
      return;
    }
    if (sentinel || requesting) return;
    requesting = true;
    try {
      const lock = await navigator.wakeLock.request('screen');
      if (!enabled || document.visibilityState !== 'visible') {
        await lock.release();
        return;
      }
      sentinel = lock;
      status.textContent = 'กำลังเปิดหน้าจอค้าง';
      lock.addEventListener('release', () => {
        if (sentinel === lock) {
          sentinel = undefined;
          status.textContent = 'พักการเปิดหน้าจอค้าง';
        }
      });
    } catch {
      if (enabled) status.textContent = 'เปิดหน้าจอค้างไม่ได้ในขณะนี้';
    } finally {
      requesting = false;
    }
  }

  document.addEventListener('visibilitychange', reconcile);
  return (value) => {
    enabled = value;
    reconcile();
  };
}
