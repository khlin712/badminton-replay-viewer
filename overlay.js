/* 動作疊圖 on the replay site: one of the player's own swings (from the 3D file) over a demo swing the venue put in the same
   file (S.demos). Display only — the swings were computed when the file was made. Neutral by design: no angles, no speeds,
   no scores. The two swings are lined up on their hit marks and both run at real speed. Loaded only when the file has demos. */
import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'})[c]);
const STROKES = ['殺球', '高遠球', '切球', '吊球', '平抽', '挑球', '放網', '推撲', '發球', '其他'];

const HTML = `
<div id="ov">
  <div id="ovside">
    <div class="ovhead"><b>動作疊圖</b><span style="flex:1"></span><button id="ovclose" title="回到回放">✕ 關閉</button></div>
    <p class="mute">把你的一拍和示範動作疊在一起，看看哪裡不一樣。</p>
    <section class="ovcard">
      <h3><i class="dot g"></i>你（藍色）</h3>
      <label>球員<select id="ovslot"></select></label>
      <label>這一拍<select id="ovhit"></select></label>
      <label>持拍手<select id="ovhand"><option value="auto">自動判斷</option><option value="R">右手</option><option value="L">左手</option></select></label>
    </section>
    <section class="ovcard">
      <h3><i class="dot d"></i>示範（橘色）</h3>
      <div class="chips" id="ovfilter"></div>
      <div id="ovlist"></div>
      <div id="ovmirror" class="mute small"></div>
    </section>
    <section class="ovcard">
      <h3>對齊</h3>
      <div class="mute small">兩拍以各自的擊球時間對齊，兩人都是原本的速度。示範早一點或晚一點時，用 ‹ › 一格一格調。</div>
      <div class="ovrow"><span class="mute">示範時間</span><button data-ovoff="-1">‹</button><button data-ovoff="1">›</button><button id="ovoffreset">回到擊球對齊</button></div>
    </section>
    <section class="ovcard">
      <h3>存下來</h3>
      <div class="ovrow"><button id="ovfreeze">儲存目前畫面（圖片）</button><button id="ovrecord">錄製慢動作短片</button></div>
      <div id="ovstatus" class="mute small"></div>
    </section>
  </div>
  <div id="ovstage">
    <canvas id="ovc"></canvas>
    <div id="ovtags"><div id="ovlegend"></div><div class="mute">側面以外的角度僅供參考：單一鏡頭拍攝，前後深度較不準</div></div>
  </div>
  <div id="ovbar">
    <div class="ovrow">
      <button id="ovplay">▶ 播放</button><button id="ovprev">‹ 格</button><button id="ovnext">格 ›</button>
      <input id="ovseek" type="range" min="0" max="1000" value="0">
      <div class="g"><span>速度</span><button data-ovr="0.25">¼×</button><button data-ovr="0.5" class="on">½×</button><button data-ovr="1">1×</button></div>
    </div>
    <div class="ovrow">
      <div class="g"><span>視角</span><button data-ovv="side" class="on">側面</button><button data-ovv="side2">另一側</button><button data-ovv="front">正面</button><button data-ovv="back">背面</button><button data-ovv="top">俯視</button></div>
      <button id="ovtrail" class="on" title="持拍手手腕最近 0.7 秒的路線">手腕軌跡</button>
    </div>
  </div>
</div>`;

/* ---------- poses ---------- */
const bsearch = (arr, t) => { let lo = 0, hi = arr.length - 1, k = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (arr[m] <= t + 1e-6) { k = m; lo = m + 1; } else hi = m - 1; } return k; };
const colsOf = jidx => { const c = {}; jidx.forEach((j, n) => c[j] = 2 + 3 * n); return c; };
// one player's pose at time t: 33 slots of [x, y, z] in metres (null where the file has no joint), blended between samples
function poseAt(S, slot, t) {
  const T = S.frames.t, f = S.frames.slots[slot].f, k = Math.max(0, bsearch(T, t)), a = f[k], b = f[k + 1];
  let row = a, u = 0;
  if (a && b && T[k + 1] - T[k] < 0.2) u = Math.min(1, Math.max(0, (t - T[k]) / (T[k + 1] - T[k])));
  else if (!a && b && T[k + 1] - t < 0.1) row = b;
  if (!row) return null;
  const P = new Array(33).fill(null);
  for (const j of S.jidx) { const c = S.col[j]; P[j] = [0, 1, 2].map(n => (u ? row[c + n] + (b[c + n] - row[c + n]) * u : row[c + n]) / 1000); }
  return P;
}
const mid = (P, a, b) => P[a] && P[b] ? [(P[a][0] + P[b][0]) / 2, (P[a][1] + P[b][1]) / 2, (P[a][2] + P[b][2]) / 2] : null;
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const median = a => { const s = a.filter(Number.isFinite).sort((x, y) => x - y); return s.length ? s[s.length >> 1] : NaN; };
const SWAP = (() => { const s = Array.from({length: 33}, (_, i) => i); [[1, 4], [2, 5], [3, 6], [7, 8], [9, 10]].forEach(([a, b]) => { s[a] = b; s[b] = a; }); for (let j = 11; j < 33; j += 2) { s[j] = j + 1; s[j + 1] = j; } return s; })();
const wristOf = c => c.hand === 'L' ? 15 : 16;
// racket hand from the swing itself: the wrist that moves faster just before and at the hit
function autoHand(S, slot, h) {
  const v = [0, 0]; let prev = null;
  for (let t = h - 0.3; t <= h + 0.08; t += 1 / 60) { const P = poseAt(S, slot, t); if (P && prev) [15, 16].forEach((j, n) => { if (P[j] && prev[j]) v[n] += dist(P[j], prev[j]); }); prev = P; }
  return v[1] >= v[0] ? 'R' : 'L';
}
// body size (torso length) and facing (hip + shoulder left→right line at the hit) of one swing
function bodyOf(c) {
  const T = c.S.frames.t, L = [];
  for (let k = Math.max(0, bsearch(T, c.hit - 1.2)); k < T.length && T[k] <= c.hit + 0.8; k++) { const P = poseAt(c.S, c.slot, T[k]), s = P && mid(P, 11, 12), hp = P && mid(P, 23, 24); if (s && hp) L.push(dist(s, hp)); }
  c.torso = median(L) || 0.5;
  let P = poseAt(c.S, c.slot, c.hit); for (let d = 1; !P && d < 10; d++) P = poseAt(c.S, c.slot, c.hit - d / 30);
  const r = P ? [P[24][0] - P[23][0] + P[12][0] - P[11][0], P[24][1] - P[23][1] + P[12][1] - P[11][1]] : [1, 0];
  c.yaw = Math.atan2(r[1], r[0]); c.hip0 = P ? mid(P, 23, 24) : [0, 0, 0];
}
// a demo as a one-player, one-shot clip with the hit at time 0
function demoClip(D) { return {title: D.name, jidx: D.clip.jidx, col: colsOf(D.clip.jidx), frames: {t: D.clip.t, slots: [{f: D.clip.f}]}}; }

/* ---------- the page part ---------- */
let built = false, S = null, G = null, Dm = null, u = 0, U0 = 0, U1 = 1, playing = false, speed = 0.5, view = 'side', showTrail = true, filter = '全部', recorder = null, onClose = null;
let renderer, scene, camera, controls, floor, grid, figG, figD, trails, raf = 0, last = 0;
const demoT = t => Dm.hit + (t - G.hit) + Dm.off;

function demoOnYou(Pd, Pg) {           // the demo moved onto you: own hip middle → yours, turned to your facing, mirrored if hands differ, torso-scaled
  if (!Pd) return null;
  const cD = mid(Pd, 23, 24), cG = Pg ? mid(Pg, 23, 24) : G.hip0; if (!cD || !cG) return null;
  const s = G.torso / Dm.torso, mir = G.hand !== Dm.hand, a = -Dm.yaw, b = G.yaw, ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b);
  const out = new Array(33).fill(null);
  for (let j = 0; j < 33; j++) {
    const p = Pd[mir ? SWAP[j] : j]; if (!p) continue;
    const x = p[0] - cD[0], y = p[1] - cD[1]; let X = x * ca - y * sa; const Y = x * sa + y * ca; if (mir) X = -X;
    out[j] = [cG[0] + s * (X * cb - Y * sb), cG[1] + s * (X * sb + Y * cb), s * p[2]];
  }
  return out;
}

const UP = new THREE.Vector3(0, 1, 0);
const BONES = [[11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28], [27, 29], [29, 31], [28, 30], [30, 32], [27, 31], [28, 32], ['sh', 'hd']];
const BR = n => ({0: .045, 1: .04, 2: .034, 3: .04, 4: .034, 5: .05, 6: .05, 7: .05, 8: .06, 9: .05, 10: .06, 11: .05, 18: .035})[n] ?? .03;
function makeFig(hex) {
  const g = new THREE.Group(), mat = new THREE.MeshStandardMaterial({color: hex, transparent: true, opacity: .55, depthWrite: false, roughness: .5, side: THREE.DoubleSide});
  const bones = BONES.map((_, n) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(BR(n), BR(n), 1, 14), mat); g.add(m); return m; });
  const joints = [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28].map(j => { const m = new THREE.Mesh(new THREE.SphereGeometry(j < 17 ? .045 : .055, 14, 10), mat); m.userData.j = j; g.add(m); return m; });
  const head = new THREE.Mesh(new THREE.SphereGeometry(.11, 20, 14), mat); g.add(head);
  const torso = new THREE.Mesh(new THREE.BufferGeometry(), mat); torso.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(12), 3)); torso.geometry.setIndex([0, 1, 2, 0, 2, 3]); g.add(torso);
  scene.add(g);
  const A = new THREE.Vector3(), B = new THREE.Vector3();
  return {set(P) {
    g.visible = !!P; if (!P) return;
    const hd = mid(P, 7, 8), at = k => k === 'sh' ? mid(P, 11, 12) : k === 'hd' ? (hd ? [hd[0], hd[1], hd[2] - 0.02] : null) : P[k];
    BONES.forEach(([a, b], n) => { const p = at(a), q = at(b), m = bones[n]; m.visible = !!(p && q); if (!m.visible) return;
      A.fromArray(p); B.fromArray(q); const d = B.clone().sub(A), L = d.length(); m.position.copy(A).addScaledVector(d, .5); m.scale.set(1, Math.max(L, 1e-4), 1); if (L > 1e-6) m.quaternion.setFromUnitVectors(UP, d.divideScalar(L)); });
    joints.forEach(m => { const p = P[m.userData.j]; m.visible = !!p; if (p) m.position.fromArray(p); });
    head.visible = !!hd; if (hd) head.position.set(hd[0], hd[1], hd[2] + 0.02);
    const c = [P[11], P[12], P[24], P[23]]; torso.visible = c.every(Boolean);
    if (torso.visible) { const pa = torso.geometry.attributes.position; c.forEach((v, n) => pa.setXYZ(n, v[0], v[1], v[2])); pa.needsUpdate = true; torso.geometry.computeVertexNormals(); torso.geometry.computeBoundingSphere(); }
  }};
}
function setTrail(key, pts) {
  const m = trails[key]; m.geometry.dispose();
  m.geometry = showTrail && pts.length >= 3 ? new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(...p))), pts.length * 2, 0.012, 6, false) : new THREE.BufferGeometry();
}

function build() {
  built = true;
  document.body.insertAdjacentHTML('beforeend', HTML);
  renderer = new THREE.WebGLRenderer({canvas: $('ovc'), antialias: true, preserveDrawingBuffer: true}); renderer.setPixelRatio(Math.min(2, devicePixelRatio)); renderer.setClearColor(0x15161c);
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(38, 1, 0.05, 100); camera.up.set(0, 0, 1);
  controls = new OrbitControls(camera, renderer.domElement); controls.enableDamping = true;
  controls.addEventListener('start', () => document.querySelectorAll('[data-ovv]').forEach(b => b.classList.remove('on')));
  scene.add(new THREE.HemisphereLight(0xffffff, 0x334455, 1.4)); const sun = new THREE.DirectionalLight(0xffffff, 1.1); sun.position.set(3, -4, 8); scene.add(sun);
  floor = new THREE.Mesh(new THREE.CircleGeometry(3.2, 48), new THREE.MeshStandardMaterial({color: 0x1f6f4a, roughness: .9})); scene.add(floor);
  grid = new THREE.PolarGridHelper(3.2, 8, 6, 48, 0x3d8f66, 0x2f7d58); grid.rotation.x = Math.PI / 2; scene.add(grid);
  figG = makeFig(0x3b8cff); figD = makeFig(0xff8a2a);
  trails = {g: new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({color: 0x7fb4ff, transparent: true, opacity: .8})), d: new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({color: 0xffb36b, transparent: true, opacity: .8}))};
  scene.add(trails.g, trails.d);

  $('ovclose').onclick = close;
  $('ovslot').onchange = () => { fillHits(null); };
  $('ovhit').onchange = () => setYou();
  $('ovhand').onchange = () => setYou();
  $('ovplay').onclick = () => { if (!playing && u >= U1 - 1e-3) u = U0; playing = !playing; $('ovplay').textContent = playing ? '❚❚ 暫停' : '▶ 播放'; };
  $('ovprev').onclick = () => { pause(); u = Math.max(U0, u - 1 / 30); }; $('ovnext').onclick = () => { pause(); u = Math.min(U1, u + 1 / 30); };
  $('ovseek').oninput = e => { pause(); u = U0 + e.target.value / 1000 * (U1 - U0); };
  document.querySelectorAll('[data-ovr]').forEach(b => b.onclick = () => { speed = +b.dataset.ovr; document.querySelectorAll('[data-ovr]').forEach(x => x.classList.toggle('on', x === b)); });
  document.querySelectorAll('[data-ovv]').forEach(b => b.onclick = () => setView(b.dataset.ovv));
  document.querySelectorAll('[data-ovoff]').forEach(b => b.onclick = () => { if (Dm) { Dm.off += +b.dataset.ovoff / 30; pause(); } });
  $('ovoffreset').onclick = () => { if (Dm) Dm.off = 0; };
  $('ovtrail').onclick = () => { showTrail = !showTrail; $('ovtrail').classList.toggle('on', showTrail); };
  $('ovfreeze').onclick = freeze; $('ovrecord').onclick = record;
  addEventListener('resize', resize);
  addEventListener('keydown', e => { if (!isOpen() || e.target.tagName === 'INPUT' && e.target.type !== 'range') return; e.stopImmediatePropagation();
    if (e.code === 'Space') { e.preventDefault(); $('ovplay').click(); } if (e.code === 'ArrowLeft') $('ovprev').click(); if (e.code === 'ArrowRight') $('ovnext').click(); if (e.code === 'Escape') close(); }, true);
}
const isOpen = () => built && $('ov').style.display !== 'none';
function pause() { playing = false; $('ovplay').textContent = '▶ 播放'; }

/* ---------- choosing: your shot (default: the shot nearest the replay's time), a demo from the file ---------- */
function fillHits(t) {
  const slot = +$('ovslot').value, hs = S.hits.map((h, n) => ({h, n})).filter(x => x.h.slot === slot);
  $('ovhit').innerHTML = hs.map(({h, n}) => `<option value="${n}">第 ${n + 1} 拍（${h.t.toFixed(2)} 秒）</option>`).join('');
  if (t != null && hs.length) $('ovhit').value = hs.reduce((a, b) => Math.abs(b.h.t - t) < Math.abs(a.h.t - t) ? b : a).n;
  setYou();
}
function setYou() {
  const h = S.hits[+$('ovhit').value]; if (!h) { G = null; refresh(); return; }
  const c = {S, slot: h.slot, hit: h.t}, hs = $('ovhand').value;
  c.hand = hs === 'auto' ? autoHand(S, c.slot, c.hit) : hs; bodyOf(c); G = c;
  refresh(true);
}
function drawList() {
  const D = S.demos, strokes = ['全部', ...STROKES.filter(s => D.some(r => r.stroke === s))];
  if (!strokes.includes(filter)) filter = '全部';
  $('ovfilter').innerHTML = strokes.length > 2 ? strokes.map(s => `<button data-f="${s}" class="${s === filter ? 'on' : ''}">${s}</button>`).join('') : '';
  $('ovfilter').querySelectorAll('[data-f]').forEach(b => b.onclick = () => { filter = b.dataset.f; drawList(); });
  $('ovlist').innerHTML = D.map((r, n) => ({r, n})).filter(({r}) => filter === '全部' || r.stroke === filter).map(({r, n}) =>
    `<div class="ovref ${Dm && Dm.n === n ? 'on' : ''}" data-n="${n}"><b>${esc(r.name)}</b> <span class="mute">${esc(r.stroke)}・${r.hand === 'L' ? '左手' : '右手'}</span>${r.source ? `<div class="mute small">${esc(r.source)}</div>` : ''}</div>`).join('');
  $('ovlist').querySelectorAll('[data-n]').forEach(el => el.onclick = () => chooseDemo(+el.dataset.n));
}
function chooseDemo(n) {
  const r = S.demos[n], c = {S: demoClip(r), slot: 0, hit: 0, hand: r.hand === 'L' ? 'L' : 'R', name: r.name, n, off: 0}; bodyOf(c); Dm = c;
  drawList(); refresh(false);
}
const nameG = () => (G && S.slots[G.slot] && S.slots[G.slot].name) || '你';
function refresh(newView) {
  const ok = !!(G && Dm);
  ['ovfreeze', 'ovrecord'].forEach(id => $(id).disabled = !ok);
  $('ovlegend').innerHTML = (G ? `<span><i style="background:#3b8cff"></i>${esc(nameG())}</span>` : '') + (Dm ? `<span><i style="background:#ff8a2a"></i>${esc(Dm.name)}</span>` : '');
  $('ovmirror').textContent = ok && G.hand !== Dm.hand ? '持拍手不同：示範動作已左右翻轉，方便對照。' : '';
  if (!G) return;
  const T = S.frames.t; U0 = Math.max(T[0], G.hit - 1.2); U1 = Math.min(T[T.length - 1], G.hit + 0.8);
  if (newView) { u = U0; setView(view === 'free' ? 'side' : view); } else u = Math.min(Math.max(u, U0), U1);
}
function setView(v) {
  view = v; document.querySelectorAll('[data-ovv]').forEach(b => b.classList.toggle('on', b.dataset.ovv === v));
  if (!G) return;
  const P = G.hip0, T = new THREE.Vector3(P[0], P[1], 0.9), r = new THREE.Vector3(Math.cos(G.yaw), Math.sin(G.yaw), 0), f = new THREE.Vector3(-r.y, r.x, 0);
  const off = {side: r.clone().multiplyScalar(4.4), side2: r.clone().multiplyScalar(-4.4), front: f.clone().multiplyScalar(4.4), back: f.clone().multiplyScalar(-4.4), top: f.clone().multiplyScalar(-0.6)}[v];
  camera.position.copy(T).add(off).add(new THREE.Vector3(0, 0, v === 'top' ? 4.6 : 0.25)); controls.target.copy(T); controls.update();
  floor.position.set(P[0], P[1], 0); grid.position.set(P[0], P[1], 0.002);
}

/* ---------- drawing ---------- */
function draw() {
  if (!G) { figG.set(null); figD.set(null); setTrail('g', []); setTrail('d', []); return; }
  const Pg = poseAt(S, G.slot, u), Pd = Dm ? demoOnYou(poseAt(Dm.S, 0, demoT(u)), Pg) : null;
  figG.set(Pg); figD.set(Pd);
  const w = wristOf(G), tg = [], td = [];                 // the demo is turned onto your racket hand (mirrored if needed)
  for (let k = 14; k >= 0; k--) {
    const q = u - k * 0.05; if (q < U0) continue;
    const a = poseAt(S, G.slot, q); if (a && a[w]) tg.push(a[w]);
    if (Dm) { const b = demoOnYou(poseAt(Dm.S, 0, demoT(q)), a); if (b && b[w]) td.push(b[w]); }
  }
  setTrail('g', tg); setTrail('d', td);
  $('ovseek').value = (u - U0) / (U1 - U0) * 1000;
}
function resize() { if (!isOpen()) return; const r = $('ovstage').getBoundingClientRect(); renderer.setSize(r.width, r.height, false); camera.aspect = r.width / Math.max(1, r.height); camera.updateProjectionMatrix(); }
function loop(now) {
  raf = requestAnimationFrame(loop); const dt = Math.min(0.1, (now - last) / 1000); last = now;
  if (playing && G) { u += dt * speed; if (u >= U1) { u = U1; if (recorder) stopRecord(); else pause(); } }
  draw(); controls.update(); renderer.render(scene, camera); if (recorder) composeFrame();
}

/* ---------- saving: a picture of the current frame, a slow-motion clip; names on top ---------- */
const comp = document.createElement('canvas'), cx = comp.getContext('2d');
function stamp(g, W, H) {
  const s = Math.max(1, W / 900); g.textBaseline = 'top'; g.fillStyle = '#000a'; g.fillRect(0, 0, W, 34 * s);
  g.font = `600 ${15 * s}px -apple-system,"PingFang TC",sans-serif`; let x = 12 * s;
  for (const [col, t] of [['#3b8cff', nameG()], ['#ff8a2a', Dm ? Dm.name : '']]) { g.fillStyle = col; g.beginPath(); g.arc(x + 5 * s, 17 * s, 5 * s, 0, 7); g.fill(); g.fillStyle = '#fff'; g.fillText(t, x + 14 * s, 9 * s); x += g.measureText(t).width + 34 * s; }
  if (S.title) { g.font = `600 ${13 * s}px -apple-system,"PingFang TC",sans-serif`; g.fillStyle = '#fff'; g.textAlign = 'right'; g.fillText(S.title, W - 12 * s, H - 26 * s); g.textAlign = 'left'; }
}
function composeFrame() { const c = renderer.domElement, W = c.width, H = c.height; if (comp.width !== W || comp.height !== H) { comp.width = W; comp.height = H; } cx.drawImage(c, 0, 0); stamp(cx, W, H); }
const download = (blob, fn) => { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = fn; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); };
const fileBase = () => (nameG() + '_動作疊圖').replace(/[\\/:*?"<>|]/g, '_');
function freeze() {
  if (!G || !Dm) return; pause(); draw(); controls.update(); renderer.render(scene, camera);
  const c = renderer.domElement, out = document.createElement('canvas'); out.width = c.width; out.height = c.height; const g = out.getContext('2d');
  g.drawImage(c, 0, 0); stamp(g, out.width, out.height);
  out.toBlob(b => { download(b, fileBase() + '.png'); $('ovstatus').textContent = '已下載目前畫面。'; }, 'image/png');
}
function stopRecord() { if (!recorder) return; const r = recorder; recorder = null; r.stop(); pause(); $('ovrecord').textContent = '錄製慢動作短片'; }
function record() {
  if (recorder) { stopRecord(); return; }
  if (!G || !Dm || typeof MediaRecorder === 'undefined' || !comp.captureStream) { $('ovstatus').textContent = '這個瀏覽器不能錄影，可以改存圖片。'; return; }
  composeFrame();
  const type = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'].find(t => MediaRecorder.isTypeSupported(t)) || '';
  const chunks = [], rec = new MediaRecorder(comp.captureStream(30), type ? {mimeType: type, videoBitsPerSecond: 6e6} : {});
  rec.ondataavailable = e => e.data.size && chunks.push(e.data);
  rec.onstop = () => { const t = rec.mimeType || type || 'video/webm'; download(new Blob(chunks, {type: t}), fileBase() + (t.includes('mp4') ? '.mp4' : '.webm')); $('ovstatus').textContent = `已下載短片（${speed}× 速度）。`; };
  recorder = rec; rec.start(200); u = U0; playing = true; $('ovplay').textContent = '❚❚ 暫停'; $('ovrecord').textContent = '■ 停止錄製'; $('ovstatus').textContent = `錄製中（${speed}× 速度，播完自動停止）…`;
}

/* ---------- open / close ---------- */
export function openOverlay(file, t, closed) {
  if (!built) build();
  if (S !== file) {                      // a new file: its players with shots, its demos
    S = file; S.col = S.col || colsOf(S.jidx); G = null; Dm = null; filter = '全部';
    const on = S.slots.filter(s => s.on && S.hits.some(h => h.slot === s.i));
    $('ovslot').innerHTML = on.map(s => `<option value="${s.i}">${esc(s.name)}</option>`).join('');
    drawList();
  }
  onClose = closed;
  $('ov').style.display = ''; document.body.classList.add('ovopen');
  // start on the shot nearest the replay's current time (that shot's player)
  const near = S.hits.filter(h => [...$('ovslot').options].some(o => +o.value === h.slot)).reduce((a, b) => !a || Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a, null);
  if (near) { $('ovslot').value = near.slot; fillHits(t); }
  if (!Dm && S.demos.length === 1) chooseDemo(0);
  resize(); last = performance.now(); cancelAnimationFrame(raf); raf = requestAnimationFrame(loop);
}
function close() {
  if (recorder) stopRecord(); pause(); cancelAnimationFrame(raf);
  $('ov').style.display = 'none'; document.body.classList.remove('ovopen'); if (onClose) onClose();
}
window.__ovsite = {get G() { return G; }, get D() { return Dm; }, get u() { return u; }, set u(v) { u = v; }, chooseDemo, demoT: t => demoT(t)};   // read-only checks
