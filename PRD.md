# PRD — Not Enough Mana Companion

- Version: 1.0 (Final)
- Status: Ready for implementation
- Platform: Mobile-first Progressive Web App (PWA)
- Language: Thai UI with English game terminology (HP, Mana, Undo)

## 1. Objective & Scope

สร้าง Personal Game Tracker สำหรับใช้แทนมณีสีแดง (HP) และสีน้ำเงิน (Mana) ในบอร์ดเกม Not Enough Mana พร้อมนับจำนวนแก้วที่หมดและตรวจสอบประวัติการเล่นย้อนหลัง ผู้เล่นแต่ละคนใช้มือถือของตนเอง เปิด URL เดียวกันผ่าน GitHub Pages แต่ข้อมูลแยกกัน ไม่ต้องมีระบบห้องหรือเชื่อมต่อกัน

หลักการ: เป็น **Game Tracker ไม่ใช่ Game Engine** ให้ผู้เล่นตัดสินกติกาเอง แอปทำหน้าที่นับและเก็บประวัติเท่านั้น ค่าเริ่มต้นด้านล่างเป็น product requirements ไม่ใช่การรับรองกติกาทุกภาคของเกม

ทุก Functional Requirement เป็น P0 สำหรับ V1 ยกเว้นส่วนที่ระบุว่า best effort หรือ optional

Out of scope: backend, database server, account registration, multiplayer/realtime sync, automatic card effects, shared mana pool, cloud backup, native app, การบังคับกติกาเกม และการตรวจจับแก้วจริงอัตโนมัติ

## 2. Functional Requirements

### FR-01 — Access Lock

- เข้าใช้งานครั้งแรกต้องกรอก Access Code โดยใช้ช่อง password และมีปุ่ม show/hide
- ตรวจสอบ SHA-256 ผ่าน Web Crypto API (`crypto.subtle.digest`) โดยใช้ UTF-8 และเปรียบเทียบ hex digest กับค่าคงที่ต่อไปนี้ (คำนวณจากรหัสที่เจ้าของกำหนดแล้ว):
  `d8489eb349d20611c56b964ec574a34cd6fb79ea1f127ad6f519767f3d0e0049`
- ห้ามใส่ plaintext access code ใน source code, tests, repository, logs หรือ README; เก็บ input เป็น string เพื่อรักษาเลข 0 ด้านหน้า
- เมื่อรหัสถูกต้อง ให้ persist สถานะ unlocked ใน localStorage; เปิดใหม่ไม่ต้องกรอกซ้ำ
- เมื่อรหัสผิด ให้แสดง error และไม่ unlock; ห้ามแสดง Game Tracker ก่อนตรวจสถานะ unlock สำเร็จ
- มี Lock App เพื่อล้างเฉพาะสถานะ unlocked โดยไม่แตะ Game Data หรือ Settings
- รองรับการ unlock แบบ offline หลังจาก assets ถูก cache สำเร็จ และใช้ secure context (HTTPS/localhost)
- เป็นเพียง client-side privacy gate ไม่ใช่ secure authentication; ห้ามอ้างว่าป้องกัน bypass หรือการแก้ localStorage ได้

### FR-02 — Health Points (HP) และ Mana Points (MP)

| Resource | Initial | Minimum | Maximum | Step |
| --- | ---: | ---: | --- | ---: |
| HP | 10 | 0 | ไม่มี business limit | 1 |
| Mana | 0 | 0 | ไม่มี business limit | 1 |
| Empty Glass | 0 | 0 | ไม่มี business limit | 1 |

- HP ใช้สีแดง, Mana ใช้สีน้ำเงิน; มีตัวเลขขนาดใหญ่และปุ่ม +/− แยกกัน
- HP เพิ่มเกิน 10 ได้ และ Mana เพิ่มได้โดยไม่ผูกกับจำนวนแก้ว
- ปุ่มลดต้องไม่ทำให้ค่าติดลบ; การกดที่ไม่เปลี่ยนค่าไม่สร้าง event
- HP = 0 ไม่ reset หรือ lock เกมโดยอัตโนมัติ
- ใช้จำนวนเต็มที่ไม่ติดลบและไม่เกิน `Number.MAX_SAFE_INTEGER`; ปฏิเสธ overflow
- ทุกการเปลี่ยนค่าที่สำเร็จต้องบันทึก History และ persist ทันที

### FR-03 — Empty Glass Tracking

- แสดงจำนวนแก้วที่หมดสะสม และ slider เลือก Mana ที่ได้รับ: min 0, max 10, step 1, default 3
- มีปุ่ม +/− ปรับ slider และแสดง preview `Mana ปัจจุบัน → Mana หลังยืนยัน`
- การลาก slider ไม่เปลี่ยน Game State และไม่สร้าง History
- เมื่อกด “ยืนยันแก้วหมด” ให้เพิ่ม Empty Glass 1 และ Mana ตามที่เลือกใน **event เดียว**; รองรับ 0 Mana
- หลัง commit สำเร็จให้ reset slider เป็น 3; ไม่ reset เมื่อบันทึกล้มเหลว
- ป้องกัน accidental double tap / duplicate submit ของปุ่มยืนยัน โดยไม่ขัดขวางการกด +/- ต่อเนื่อง
- ผู้เล่นเป็นผู้ยืนยันว่าแก้วหมดจริง; Mana ที่เพิ่มผ่านปุ่ม + ปกติต้องแยก event จากการหมดแก้ว
- Slider เป็น transient UI state; เมื่อเปิดแอปใหม่เริ่มที่ 3 ไม่ใช่ข้อมูลเกมที่ต้อง persist

### FR-04 — Action History & Auditability

- ใช้ append-only event log ตั้งแต่เริ่มเกมจนผู้ใช้ยืนยัน Clear Game; ไม่ตัดรายการเก่าโดยอัตโนมัติ
- Event types: `GAME_STARTED`, `HEALTH_CHANGED`, `MANA_CHANGED`, `GLASS_FINISHED`, `ACTION_UNDONE`
- Event มี sequence number ต่อเกม, timestamp (ISO 8601 UTC), type, before/after snapshot ของ HP/Mana/Empty Glass, delta ของค่าที่เปลี่ยน และ targetEventId สำหรับ Undo
- มี `gameId` และ schema version ใน persisted game record; sequence number เป็นลำดับหลักแม้เวลาเครื่องจะเปลี่ยน
- `GAME_STARTED` เป็น event แรก มี initial state และ before เป็น null
- UI แสดงรายการล่าสุดก่อน พร้อมลำดับ, เวลาท้องถิ่น, action, delta และค่าก่อน → หลัง; ระบุ event ที่ถูก undo แล้วโดยไม่ลบออก
- History scroll ได้และเข้าถึงทุก event; ไม่มีปุ่มลบ/แก้ไขทีละรายการ
- Copy History แบบอ่านง่าย และ Export JSON ของเกมทั้งหมด (รวม Undo) เพื่อให้เพื่อนตรวจสอบ; หาก Clipboard API ใช้ไม่ได้ให้มี fallback เช่น downloadable text
- ไม่ส่ง History ไป server; export เกิดจากการกระทำของผู้ใช้เท่านั้น

### FR-05 — Undo

- Undo ย้อนกลับ action ที่เปลี่ยนเกมล่าสุดและยังไม่ถูก undo; รองรับหลายครั้ง
- คืนค่าทุก resource ที่ action นั้นเปลี่ยน เช่น Undo GLASS_FINISHED ต้องคืนทั้ง Mana และจำนวนแก้ว
- สร้าง `ACTION_UNDONE` ใหม่พร้อมอ้างอิง targetEventId; ห้ามลบหรือแก้ original event
- ห้าม undo GAME_STARTED หรือ undo event โดยตรง; disable ปุ่มเมื่อไม่มี action ที่ย้อนกลับได้
- Undo ต้องทำงานถูกต้องหลัง refresh/reopen และหลังมี action ใหม่ต่อจากการ undo
- ไม่ต้องทำ Redo ใน V1

### FR-06 — Persistence & Error Handling

- ใช้ localStorage เป็น local persistence; ไม่มี TTL, daily reset หรือ automatic history pruning
- เก็บ Game Data, Auth และ Settings แยก key; ตัวอย่าง `nem:game:v1`, `nem:auth:v1`, `nem:settings:v1`
- Game record ทั้งหมดถูก persist ด้วย `setItem` ครั้งเดียวต่อ action (รวม HP/Mana/Glass/History ใน record เดียว); derive current state จาก event log ไม่เก็บ current state แยกเป็นอีก key
- ลำดับ commit: validate action → build candidate log/state → persist → update UI; ถ้า persist ไม่สำเร็จ ห้ามแสดงว่า action สำเร็จและคง state เดิมไว้ พร้อม error ที่มองเห็นได้
- Restore เมื่อเปิดแอปหรือ refresh โดย validate schema, event sequence และ state transitions; ข้อมูล missing จริงเท่านั้นจึงเริ่มเกมใหม่
- หากข้อมูล corrupt, schema ไม่รองรับ หรืออ่าน storage ไม่ได้ ให้แจ้ง error และไม่ overwrite/reset อัตโนมัติ; ให้ export raw data หากอ่านได้ และอนุญาต explicit confirmed reset เท่านั้น
- ข้อมูลและ unlock state ต้องอยู่ต่อเมื่อ refresh, ปิด tab/browser/PWA, restart โทรศัพท์ หรือ deploy version ใหม่ โดยใช้ storage context เดิมและ browser ยังเก็บ site data อยู่
- ขอ `navigator.storage.persist()` เมื่อรองรับ (best effort); ไม่ block แอปหากถูกปฏิเสธ
- รองรับหนึ่ง active game instance ต่อ storage context; เมื่อมี storage event จาก tab อื่น ให้ restore/validate state ล่าสุด ไม่เขียนทับจาก stale state; simultaneous multi-tab editing ไม่ใช่ guaranteed use case
- ห้ามใช้ `localStorage.clear()`; Clear Game/Lock App ลบหรือแทนที่เฉพาะ key ที่เกี่ยวข้อง

### FR-07 — Clear Game

- แสดง confirmation ที่ชัดเจนว่าข้อมูลเกมและ History เดิมจะถูกลบ; Cancel ไม่เปลี่ยนข้อมูล
- เมื่อยืนยัน ให้แทนที่ game record ด้วย gameId ใหม่, GAME_STARTED ใหม่, HP 10, Mana 0, Empty Glass 0 และ reset slider เป็น 3 หลัง persist สำเร็จ
- ไม่ล้าง Auth, Settings หรือ PWA asset cache; ไม่ logout และไม่ uninstall
- ไม่สามารถ undo การ Clear Game; ไม่ต้องเก็บประวัติข้ามเกมใน V1

### FR-08 — PWA & Offline (P0)

- Install บน Android Chrome และ iOS Safari (Add to Home Screen/Open as Web App ตาม OS); มี custom app icon และเปิดแบบ standalone
- Manifest: name `Not Enough Mana`, short_name `Mana`, stable id, relative `start_url`/`scope`, `display: standalone`, portrait preference, theme/background color
- Icons: 192x192 PNG, 512x512 PNG, 512x512 maskable PNG และ 180x180 Apple Touch Icon; ใช้ original fantasy gem artwork ไม่ใช้ official artwork โดยไม่มีสิทธิ์
- แสดง Install App เมื่อ `beforeinstallprompt` พร้อมใช้งาน; iOS ให้แสดงวิธี Add to Home Screen แทน; ซ่อนคำแนะนำเมื่อเปิดแบบ standalone
- Service worker precache app shell และ assets ที่จำเป็นทั้งหมด รวม auth/game modules; offline readiness หลัง install/cache สำเร็จเท่านั้น
- หลัง initial online load/cache สำเร็จ ต้องเปิดแอปใหม่และเล่น offline ได้ครบ รวม unlock, history, undo และ clear game
- ใช้ versioned cache names ที่มี prefix เฉพาะแอป; cache activation ลบเฉพาะ cache รุ่นเก่าของแอป ห้ามลบ localStorage หรือ cache ของแอปอื่น
- เมื่อ version ใหม่พร้อม ให้แสดงข้อความ Update available; ผู้ใช้เลือก update/reload เอง ห้ามบังคับ reload ระหว่างเล่น; ต้องไม่สูญเสีย Game Data หรือ Auth
- ใช้ relative paths ทุก asset/service worker registration และรองรับ GitHub Pages project path (`/<repository>/`); ไม่พึ่ง CDN หรือ external runtime assets
- Screen Wake Lock เป็น best effort, เปิด/ปิดได้; reacquire เมื่อกลับ foreground หากผู้ใช้เปิดไว้และ browser รองรับ; failure ไม่ block gameplay

## 3. UI/UX

Mobile-first, single-column, dark fantasy theme, usable from 320 CSS px upward, no horizontal scroll. รองรับ safe-area ของมือถือและ touch targets อย่างน้อย 48 × 48 CSS px; ใช้ semantic HTML, accessible labels, keyboard focus และ contrast ที่อ่านง่าย (ไม่ใช้สีเพียงอย่างเดียวในการสื่อความหมาย)

หน้าหลักเรียงจากบนลงล่าง:

1. Header: Not Enough Mana, local/offline status และเมนู Install/Lock/Settings ตามสถานะ
2. HP card (red): `[-] 10 [+]`
3. Mana card (blue): `[-] 0 [+]`
4. Empty Glass card (gold): count, slider 0–10, step buttons, Mana preview, confirm button
5. Action History: newest first, Undo, Copy/Export
6. Clear Game: แยกจาก gameplay controls และต้อง confirm

หน้าล็อก: app icon/name, access code input, show/hide, Unlock, error message; แสดง install hint เมื่อเหมาะสม

ไม่ต้องมี modal สำหรับทุกการเพิ่ม/ลด HP หรือ Mana; ไม่มี animation ที่รบกวนการเล่น และไม่มี external font dependency

## 4. Technical Decisions (embedded ADR)

- Static client-side PWA: HTML5 + CSS + Vanilla JavaScript ES modules; no framework, backend, runtime dependencies หรือ build requirement สำหรับ deployment
- Event-driven domain logic แบบ pure functions; event log เป็น single source of truth; แยก UI, domain, auth และ storage เพื่อทดสอบได้
- localStorage เหมาะกับข้อมูลเกมขนาดเล็ก; persist ทุก action โดยไม่ debounce การบันทึก; แสดง quota/storage error แทนการตัด History
- Web Crypto API สำหรับ access gate; Service Worker + Cache Storage สำหรับ app assets; ไม่ใช้ cache เป็นแหล่งเก็บ Game Data
- ใช้ Node.js built-in test runner (`node --test`) สำหรับ unit tests; package.json ใช้สำหรับ ESM/tests เท่านั้น ไม่ต้องติดตั้ง runtime dependency

Suggested repository:

```text
not-enough-mana/
├── index.html
├── manifest.webmanifest
├── sw.js
├── icons/
├── css/styles.css
├── js/
│   ├── app.js
│   ├── game.js
│   ├── storage.js
│   ├── auth.js
│   └── pwa.js
├── tests/
├── package.json
├── PRD.md
└── README.md
```

Example persisted record shape (illustrative, not a required literal schema):

```json
{
  "schemaVersion": 1,
  "gameId": "unique-game-id",
  "events": [
    {
      "id": 1,
      "timestamp": "2026-12-10T12:00:00.000Z",
      "type": "GAME_STARTED",
      "before": null,
      "after": { "hp": 10, "mana": 0, "emptyGlass": 0 }
    }
  ]
}
```

## 5. Acceptance Criteria & Testing

Automated unit/integration checks (include failure scenarios, not just happy paths):

- [ ] Correct hash unlocks, wrong input does not; no plaintext code in repository; remember unlock, Lock App preserves game.
- [ ] Initial state HP 10 / Mana 0 / Glass 0; HP > 10 works; zero floor and integer bounds enforced; no-op creates no event.
- [ ] Slider accepts 0–10 inclusive; preview does not mutate game; default 3; successful confirm adds one glass and selected Mana in one event, including 0; double submit is guarded.
- [ ] Every accepted mutation has correct sequence, timestamp, before/after; export includes full log.
- [ ] Multi-undo and action-after-undo work; undo glass restores both resources; original event remains; undo works after restore.
- [ ] Restore produces identical state/history; corrupt data and storage read/write/quota failures do not silently reset or falsely commit.
- [ ] Clear confirmation cancel is no-op; confirm starts new game and preserves auth/settings; Lock does not clear game.

Manual browser smoke tests (Android Chrome and iOS Safari/PWA, plus desktop if available):

- [ ] Layout and controls work on narrow mobile screens; keyboard and accessibility basics work.
- [ ] Refresh, close/reopen browser/PWA, and device restart preserve state/history/unlock in the same storage context.
- [ ] Install displays correct icon/name and launches standalone; unsupported install APIs degrade gracefully.
- [ ] After initial caching, airplane mode supports cold launch, unlock, HP/MP, glass, history, undo and clear.
- [ ] Service worker update on same deployment origin preserves game/auth and does not force reload mid-game.
- [ ] Deploy at a GitHub Pages repository subpath; no missing assets, manifest or service worker scope errors.
- [ ] Clear HTTP cache alone is not treated as Clear Game; Clear Site Data removes local data as controlled by browser.

## 6. Deployment & Deliverables

- GitHub Pages, public static repository, HTTPS, no recurring backend infrastructure costs.
- Deploy directly from repository root/branch through GitHub Pages; avoid unnecessary build pipelines. Do not publish or modify remote repository without owner authorization.
- Deliver complete runnable source, PWA icons, automated tests and README with local run instructions, test command, GitHub Pages setup, Android/iOS installation, update behavior and known limitations.
- Local development via static HTTP server on localhost (not `file://`), because service worker and Web Crypto require compatible secure context.

## 7. Known Limitations

- Access gate and audit history are client-controlled, not tamper-proof. The public code/hash can be inspected, bypassed or attacked offline; timestamp and storage may be manipulated. ไม่ใช้รหัสนี้เป็นรหัสจริงของระบบอื่น
- No automatic verification that a glass is empty; ผู้เล่นตรวจสอบร่วมกันเอง
- Data is local to browser/storage context and origin; no cross-device sync. iOS installed PWA may have a different storage context from Safari. Install first, then unlock/start game in the installed app.
- Closing app normally should not delete data, but clear site data, private browsing, OS/browser eviction, uninstall or origin change may do so. Persistent storage request is not a guarantee. HTTP cache and localStorage are different.
- Multiple simultaneous tabs and malicious local modifications are outside guaranteed integrity; no trusted server.

## 8. Implementation Instructions for Codex

Implement this PRD in the current repository. Inspect existing files first; preserve compatible existing work, keep changes scoped, and prefer the simplest maintainable solution. Do not add a framework, backend, analytics or runtime dependencies unless explicitly requested. Generate actual icon assets and verify they have the required sizes. Run automated tests and available browser smoke checks, fix failures, and report changed files, test results, limitations and any requirement not verified. Do not claim real-device testing or deployment unless actually performed. Do not commit/push/deploy without explicit permission.
