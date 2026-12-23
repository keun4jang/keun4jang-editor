// 릴스 편집기 — 화면 좌표는 완성본(1080x1920) 기준, 캔버스는 절반(540x960)으로 그린다.
// 시간: clip.in/out, sub.s/e 는 모두 "원본 초". 릴스 시간은 클립 길이를 이어 붙여 계산한다.
const $ = (s, el = document) => el.querySelector(s);
const OUT_W = 1080, OUT_H = 1920, K = 0.5;
// 프로젝트 설정(/api/config): 이름, 원본 목록(id·크기·길이), 초당 프레임, 기본 색감, 기본 화면 배치
let CFG = { name: "", sources: [], fps: 29.97, defaultLook: "refwarm", hasLogo: false, style: {}, mcLabel: "진행자" };
let DEFAULT_STYLE = { titleSize: 60, titleY: 575, videoY: 656, videoH: 608, koSize: 46, enSize: 36, koY: 1110, enY: 1170,
  outline: 3, showEn: true, logo: true, logoX: 438, logoY: 1566 };
const SRCS = () => CFG.sources.map(s => s.id);
const srcInfo = id => CFG.sources.find(s => s.id === id) || { id, w: 1920, h: 1080, duration: 0, label: "" };
const mediaUrl = (id, tag) => "/media/proxy/" + encodeURIComponent(id) + ".mp4?" + (tag || "dn" + ((CFG.proxyTags || {})[id] || ""));  // 프록시를 다시 만들면 주소가 바뀌어 브라우저가 새로 받는다
const STATUS = ["초안", "검토중", "완료", "보류"];

let P = null;             // 프로젝트
let cur = null;           // 현재 릴스 id
let selClip = -1;         // 선택한 클립 index
let T = {};               // 받아쓰기 {원본id: {segments}}
let undoStack = [];
let LOOKS = [];  // 편집기/looks.json 색감 프리셋
let DEFAULT_LOOK = "refwarm";
let saveTimer = null, lastSnap = "", knownMtime = 0, dirty = false, deletedIds = [];

// ---------- 저장 / 되돌리기 ----------
async function load() {
  P = await (await fetch("/api/project")).json();
  try { knownMtime = (await (await fetch("/api/status")).json()).project_mtime; } catch (e) {}
  if (!P.reels) P = { version: 1, reels: [] };
  P.style = Object.assign({}, DEFAULT_STYLE, P.style || {});
  P.reels.forEach(normReel);
  cur = P.current && P.reels.find(r => r.id === P.current) ? P.current : (P.reels[0] || {}).id;
  lastSnap = JSON.stringify(P);
  $("#saveState").textContent = "불러옴";
  renderAll();
}
function normReel(r) {
  r.clips = r.clips || []; r.look = Object.assign({ exposure: 0, contrast: 1, saturation: 1, warmth: 0 }, r.look || {});
  r.clips.forEach(c => { c.subs = c.subs || []; c.zoom = c.zoom || 1; if (c.x == null) c.x = 0.5; if (c.y == null) c.y = 0.5; });
  r.status = r.status || "초안";
}
// 클립 안 자막을 빈틈 없이: 첫 자막은 클립 시작부터, 마지막은 클립 끝까지, 사이는 다음 자막 시작까지. 클립 밖 자막은 버린다.
function normSubs(c) {
  const subs = (c.subs || []).filter(s => s.e > c.in + 0.01 && s.s < c.out - 0.01).sort((a, b) => a.s - b.s);
  subs.forEach((s, j) => { if (j === 0) s.s = +c.in.toFixed(3); s.e = j + 1 < subs.length ? subs[j + 1].s : +c.out.toFixed(3); });
  c.subs = subs;
}
function changed(rerender = true) {
  P.reels.forEach(r => r.clips.forEach(normSubs));
  undoStack.push(lastSnap); if (undoStack.length > 200) undoStack.shift();
  P.current = cur; lastSnap = JSON.stringify(P);
  $("#saveState").textContent = "저장 대기…"; dirty = true;
  clearTimeout(saveTimer); saveTimer = setTimeout(save, 600);
  if (rerender) renderAll(); else { renderReelList(); renderTimeline(); draw(); }
}
async function save() {
  try {
    const r = await (await fetch("/api/project", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(Object.assign({}, P, { _deleted: deletedIds })) })).json();
    $("#saveState").textContent = "저장됨 " + r.saved; knownMtime = r.mtime; dirty = false;
  } catch (e) { $("#saveState").textContent = "⚠ 저장 실패 — 서버가 꺼졌나요?"; }
}
function undo() {
  if (!undoStack.length) return;
  P = JSON.parse(undoStack.pop()); lastSnap = JSON.stringify(P);
  if (!P.reels.find(r => r.id === cur)) cur = (P.reels[0] || {}).id;
  clearTimeout(saveTimer); saveTimer = setTimeout(save, 300); renderAll();
}
const reel = () => P && P.reels ? P.reels.find(r => r.id === cur) : null;

// ---------- 시간 계산 ----------
const dur = c => Math.max(0, c.out - c.in);
const reelDur = r => r.clips.reduce((a, c) => a + dur(c), 0);
// 릴스 시간 기준 자막 목록. 다음 자막까지 빈틈(1.5초 미만)은 앞 자막을 늘려 메운다(컷 경계 포함). export.py 의 reel_subs 와 같은 규칙.
const SUB_FILL = 99, SUB_SNAP = 0.3;  // export.py 와 같게: 빈틈은 항상 메운다
function reelSubs(r) {
  const out = [], cuts = []; let acc = 0;
  r.clips.forEach((c, ci) => {
    (c.subs || []).forEach((s, sj) => {
      const a = Math.max(s.s, c.in), b = Math.min(s.e, c.out);
      if (b > a) out.push({ t0: acc + a - c.in, t1: acc + b - c.in, ko: s.ko, en: s.en, i: ci, j: sj });
    });
    acc += c.out - c.in; cuts.push(acc);
  });
  // 컷 경계 0.3초 안에서 바뀌는 자막은 컷 순간에 맞춰 바뀌게(한두 프레임 어긋나 튀는 것 방지)
  for (const x of out) { const k = cuts.find(t => Math.abs(t - x.t0) < SUB_SNAP); if (k !== undefined && k < x.t1 - 0.2) x.t0 = k; }
  for (let i = 0; i < out.length; i++) {
    const nx = out[i + 1];
    if (nx && nx.t0 - out[i].t1 < SUB_FILL) out[i].t1 = nx.t0;
    else if (!nx && acc - out[i].t1 < SUB_FILL) out[i].t1 = acc;
  }
  return out;
}
// 제목이 화면(좌우 50px 여백)을 넘으면 가운데에 가까운 띄어쓰기에서 두 줄로 나눈다. export.py title_lines 와 같은 규칙.
function titleLines(t, measure) {
  if (measure(t) <= OUT_W - 100) return [t];
  const sp = [...t.matchAll(/ /g)].map(m => m.index); if (!sp.length) return [t];
  const mid = measure(t) / 2; let best = sp[0], bd = 1e9;
  for (const i of sp) { const d = Math.abs(measure(t.slice(0, i)) - mid); if (d < bd) { bd = d; best = i; } }
  return [t.slice(0, best), t.slice(best + 1)];
}
function locate(r, t) { // 릴스 시간 -> {i, ts(원본초)}
  let acc = 0;
  for (let i = 0; i < r.clips.length; i++) {
    const d = dur(r.clips[i]);
    if (t < acc + d || i === r.clips.length - 1) return { i, ts: r.clips[i].in + Math.min(Math.max(0, t - acc), d) };
    acc += d;
  }
  return null;
}
const clipStart = (r, i) => r.clips.slice(0, i).reduce((a, c) => a + dur(c), 0);
const fmt = s => { s = Math.max(0, s); const m = Math.floor(s / 60); return m + ":" + (s % 60).toFixed(1).padStart(4, "0"); };
const fmtH = s => { const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = Math.floor(s % 60); return (h ? h + ":" : "") + String(m).padStart(2, "0") + ":" + String(x).padStart(2, "0"); };

// ---------- 미리보기 소리: 내보내기와 비슷하게(말소리 EQ + 압축 + 크게 + 리미터) ----------
// 원본 녹음은 아주 작아서(-35dB 안팎) 그대로 들으면 작게 들린다. export.py 의 voice/loudnorm/alimiter 를 흉내낸다.
let AC = null, BUS = null, METER = null, MON = null, TRIM = null;
const monVol = () => +(localStorage.getItem("monVol") ?? 1);
// 노이즈 줄이기(expander.js)는 불러오는 데 잠깐 걸리므로, 그 전에는 그냥 통과시키는 노드를 자리에 둔다
let EXP = null;
function ensureAudio() {
  if (!AC) {
    AC = new (window.AudioContext || window.webkitAudioContext)();
    EXP = AC.createGain();
    // 노이즈 제거는 프록시 소리에 미리 넣어 둠(작업/make_proxy_dn.py, 내보내기와 같은 값). expander.js 는 이제 안 씀.
    const f = (type, freq, q, g) => { const n = AC.createBiquadFilter(); n.type = type; n.frequency.value = freq; if (q) n.Q.value = q; if (g !== undefined) n.gain.value = g; return n; };
    // audioMode "fixed"(config audio.level): 쉼 구간을 끌어올리지 않게 완만한 압축 + 적은 증폭(export.py 의 프로젝트별 소리와 비슷하게)
    const fixed = CFG.audioMode === "fixed";
    const comp = AC.createDynamicsCompressor(); comp.threshold.value = fixed ? -24 : -30; comp.ratio.value = fixed ? 3 : 5; comp.attack.value = fixed ? 0.01 : 0.005; comp.release.value = fixed ? 0.25 : 0.15; comp.knee.value = 6;
    const gain = AC.createGain(); gain.gain.value = fixed ? 2.2 : 6;
    const lim = AC.createDynamicsCompressor(); lim.threshold.value = -8; lim.ratio.value = 20; lim.attack.value = 0.001; lim.release.value = 0.08; lim.knee.value = 0;
    // 브라우저 압축기는 스스로 소리를 키우므로(자동 보정) 끝에서 다시 낮추고, 남는 피크는 부드럽게 눌러 0dB 를 넘지 않게 한다
    TRIM = AC.createGain(); TRIM.gain.value = 1.4;
    const soft = AC.createWaveShaper(); const cur = new Float32Array(2049); for (let k = 0; k < 2049; k++) { const x = k / 1024 - 1; cur[k] = 0.97 * Math.tanh(x / 0.97); } soft.curve = cur;
    const chain = [f("highpass", 90, 0.7), EXP, f("peaking", 250, 1, -3), f("peaking", 3000, 1.2, 3.5), f("peaking", 7000, 1, 1.5), comp, gain, lim, TRIM, soft];
    const end = chain.reduce((a, b) => (a.connect(b), b)); EXP._next = chain[chain.indexOf(EXP) + 1];
    // dB 게이지: 내보내기와 비슷한 소리(듣기 볼륨 적용 전)를 잰다
    METER = AC.createAnalyser(); METER.fftSize = 2048; end.connect(METER);
    MON = AC.createGain(); MON.gain.value = monVol(); end.connect(MON); MON.connect(AC.destination);
    BUS = chain[0];
    Object.values(pool).forEach(routeAudio); routeAudio($("#srcVideo"));
  }
  if (AC.state === "suspended") AC.resume();
}
// 영상마다 게인 노드를 하나 둬서 클립 볼륨(c.gain, dB)을 적용한다
function routeAudio(v) { if (!AC || !v || v._routed) return; try { const g = AC.createGain(); AC.createMediaElementSource(v).connect(g); g.connect(BUS); v._g = g; v._routed = true; } catch (e) { } }
let XF = 1001 / 30000;  // 1프레임(설정을 읽은 뒤 맞춘다)
function applyClipGain(r, i, fadeIn) {
  const c = r && r.clips[i]; const v = c && clipVid(r, i); if (!v || !v._g) return;
  v._fading = false; const g = v._g.gain, target = Math.pow(10, (c.gain || 0) / 20), t = AC.currentTime;
  g.cancelScheduledValues(t);
  if (fadeIn) {
    // 브라우저는 play() 뒤 수십 ms 늦게 소리를 내므로, 실제로 재생이 시작된 순간부터 1프레임 동안 올린다(바로 올리면 '툭' 튄다)
    g.setValueAtTime(0, t);
    let done = false; const go = () => { if (done) return; done = true; const n = AC.currentTime; g.cancelScheduledValues(n); g.setValueAtTime(0, n); g.linearRampToValueAtTime(target, n + XF); };
    const t0 = v.currentTime, wait = () => { if (done) return; if (v.currentTime !== t0) go(); else setTimeout(wait, 4); };
    setTimeout(wait, 4); setTimeout(go, 250);   // 숨긴 영상은 프레임 알림이 없어서 재생 시각이 움직이는지로 본다(늦어도 0.25초 뒤엔 올림)
  } else g.setValueAtTime(target, t);
}
function xfadeOut(v) {
  if (!v._g) { v.pause(); return; }
  const g = v._g.gain, t = AC.currentTime; g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.linearRampToValueAtTime(0, t + Math.min(XF, Math.max(0.004, g.value * XF)));
  setTimeout(() => { if (!playing || !Object.values(pool).some(x => x === v && x === clipVid(reel(), playI))) v.pause(); }, XF * 1000 + 15);
}
document.addEventListener("pointerdown", ensureAudio, true); document.addEventListener("keydown", ensureAudio, true);

// ---------- 비디오 풀 (소스마다 2개씩, 다음 클립을 미리 찾아둔다) ----------
const pool = {};
function vid(src, slot) {
  const k = src + "_" + slot;
  if (!pool[k]) {
    const v = document.createElement("video");
    v.src = mediaUrl(src); v.preload = "auto"; v.playsInline = true;
    v.addEventListener("seeked", () => { if (!playing) draw(); });
    $("#pool").appendChild(v); pool[k] = v; routeAudio(v);
  }
  return pool[k];
}
const clipVid = (r, i) => vid(r.clips[i].src, i % 2);

// ---------- 재생 ----------
let playing = false, playI = 0, tReel = 0;
function seekReel(t) {
  const r = reel(); if (!r || !r.clips.length) return;
  tReel = Math.max(0, Math.min(t, reelDur(r)));
  const L = locate(r, tReel); playI = L.i;
  const v = clipVid(r, L.i); if (Math.abs(v.currentTime - L.ts) > 0.03) v.currentTime = L.ts;
  preseek(r, L.i + 1); draw();
}
function preseek(r, i) { if (i < r.clips.length) { const v = clipVid(r, i); if (v !== clipVid(r, i - 1)) v.currentTime = r.clips[i].in; } }
function play() {
  const r = reel(); if (!r || !r.clips.length) return;
  if (tReel >= reelDur(r) - 0.05) seekReel(0);
  Object.values(pool).forEach(v => v.pause()); $("#srcVideo").pause();  // 원본과 겹쳐 들리지 않게
  playing = true; $("#playBtn").textContent = "❚❚ 정지";
  const L = locate(r, tReel); playI = L.i; const v = clipVid(r, playI); v.currentTime = L.ts; applyClipGain(r, playI); v.play(); preseek(r, playI + 1);
  requestAnimationFrame(tick);
}
function stop() { playing = false; Object.values(pool).forEach(v => v.pause()); $("#playBtn").textContent = "▶ 재생"; draw(); }
function tick() {
  if (!playing) return;
  const r = reel(); const c = r.clips[playI]; const v = clipVid(r, playI);
  if (!v._fading && playI + 1 < r.clips.length && v.currentTime >= c.out - XF - 0.017) {
    v._fading = true; const g = v._g && v._g.gain;
    if (g) { const n = AC.currentTime, left = Math.max(0.005, c.out - v.currentTime); g.cancelScheduledValues(n); g.setValueAtTime(g.value, n); g.linearRampToValueAtTime(0, n + left); }
  }
  if (v.currentTime >= c.out - 0.02 || v.ended) {
    v._fading = false;
    if (playI + 1 < r.clips.length) {
      // 소리 디졸브 1프레임: 앞 클립 소리를 33ms 동안 줄이며 다음 클립 소리를 올린다(영상은 바로 바뀜)
      xfadeOut(v);
      playI++; const n = r.clips[playI]; const nv = clipVid(r, playI);
      if (Math.abs(nv.currentTime - n.in) > 0.05) nv.currentTime = n.in;
      applyClipGain(r, playI, true); nv.play(); const pi = playI; setTimeout(() => { if (playing && playI === pi) preseek(r, pi + 1); }, 60);
    } else if ($("#loopChk").checked) { tReel = 0; playI = 0; const nv = clipVid(r, 0); nv.currentTime = r.clips[0].in; nv.play(); preseek(r, 1); }
    else { tReel = reelDur(r); stop(); return; }
  }
  const cc = r.clips[playI];
  tReel = clipStart(r, playI) + Math.max(0, Math.min(clipVid(r, playI).currentTime - cc.in, dur(cc)));
  draw(); requestAnimationFrame(tick);
}

// ---------- 그리기 ----------
const cv = $("#cv"), ctx = cv.getContext("2d");
const logoImg = new Image(); logoImg.onload = () => draw();
function cropRect(c, S) { // 원본 픽셀 기준 잘라낼 영역
  const SRC_W = srcInfo(c.src).w, SRC_H = srcInfo(c.src).h;
  const A = OUT_W / S.videoH; let h = SRC_H / c.zoom, w = h * A;
  if (w > SRC_W) { w = SRC_W; h = w / A; }
  let x = c.x * SRC_W - w / 2, y = c.y * SRC_H - h / 2;
  x = Math.max(0, Math.min(SRC_W - w, x)); y = Math.max(0, Math.min(SRC_H - h, y));
  return { x, y, w, h };
}
function applyLook(L) {
  const b = Math.pow(2, L.exposure), c = L.contrast, w = L.warmth;
  const ic = 0.5 - 0.5 * c;
  $("#fR").setAttribute("slope", b * (1 + 0.06 * w) * c); $("#fR").setAttribute("intercept", ic);
  $("#fG").setAttribute("slope", b * c); $("#fG").setAttribute("intercept", ic);
  $("#fB").setAttribute("slope", b * (1 - 0.06 * w) * c); $("#fB").setAttribute("intercept", ic);
  const pr = LOOKS.find(x => x.id === (L.preset || DEFAULT_LOOK)) || { r: [0, 1], g: [0, 1], b: [0, 1], sat: 1 };
  $("#tR").setAttribute("tableValues", pr.r.join(" ")); $("#tG").setAttribute("tableValues", pr.g.join(" ")); $("#tB").setAttribute("tableValues", pr.b.join(" "));
  $("#fS").setAttribute("values", L.saturation * pr.sat);
}
function FAM(S) { return S && S.font === "nanumneo" ? "NSN" : "PTD"; }
function wrapText(text, size, maxW) { return [text]; }
function drawText(text, x, y, size, weight, S, emphasis) {
  text = String(text).split("*").join("");
  ctx.font = `${weight} ${size}px ${FAM(S)}`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.letterSpacing = (size <= S.koSize ? (S.spacing || 0) * size / S.koSize : 0) + "px";   // 자간(px, 음수면 좁게) — 내보내기 ASS Spacing 과 같은 값
  if (S.outline > 0) { ctx.lineJoin = "round"; ctx.lineWidth = S.outline * 2; ctx.strokeStyle = `rgba(0,0,0,${S.outlineAlpha ?? 0.75})`; ctx.strokeText(text, x, y); }
  ctx.fillStyle = "#fff"; ctx.fillText(text, x, y); ctx.letterSpacing = "0px";
}
function draw() {
  const r = reel(); const S = P ? P.style : DEFAULT_STYLE;
  ctx.setTransform(K, 0, 0, K, 0, 0); ctx.fillStyle = "#000"; ctx.fillRect(0, 0, OUT_W, OUT_H);
  if (!r) return;
  let L = null;
  if (r.clips.length) {
    L = locate(r, tReel); const c = r.clips[L.i]; const v = clipVid(r, L.i);
    if (v.readyState >= 2) {
      const cr = cropRect(c, S), sx = v.videoWidth / srcInfo(c.src).w;
      applyLook(r.look); ctx.filter = "url(#look)";
      ctx.drawImage(v, cr.x * sx, cr.y * sx, cr.w * sx, cr.h * sx, 0, S.videoY, OUT_W, S.videoH);
      ctx.filter = "none";
    } else { ctx.fillStyle = "#222"; ctx.fillRect(0, S.videoY, OUT_W, S.videoH); }
    // 자막
    const sub = reelSubs(r).find(s => tReel >= s.t0 && tReel < s.t1);
    if (sub) {
      if (sub.ko) drawText(sub.ko, OUT_W / 2, S.koY, S.koSize, 500, S);
      if (sub.en && S.showEn) drawText(sub.en, OUT_W / 2, S.enY, S.enSize, 500, S);
    }
  } else { ctx.fillStyle = "#1a1a1a"; ctx.fillRect(0, S.videoY, OUT_W, S.videoH); ctx.fillStyle = "#666"; ctx.font = "500 40px PTD"; ctx.textAlign = "center"; ctx.fillText("아래 받아쓰기에서 구간을 골라 클립을 추가하세요", OUT_W / 2, S.videoY + S.videoH / 2); }
  // 제목
  ctx.font = `600 ${S.titleSize}px ${FAM(S)}`; ctx.fillStyle = "#fff"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  const tl = titleLines(r.title || "", t => ctx.measureText(t).width), lh = S.titleSize * 1.25;
  tl.forEach((t, i) => ctx.fillText(t, OUT_W / 2, S.titleY - (tl.length - 1 - i) * lh));  // 마지막 줄이 세로 위치에 오고 위로 쌓인다
  if (S.nameCard && r.speaker) {  // 이름·소속 카드 (export.py write_ass 와 같은 위치)
    ctx.font = `500 ${S.nameSize || 34}px ${FAM(S)}`; ctx.fillStyle = "#bbb"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(r.speaker, OUT_W / 2, S.nameY || 1330);
  }
  if (S.logo && logoImg.complete && logoImg.naturalWidth) ctx.drawImage(logoImg, S.logoX, S.logoY);
  // 위치 표시
  $("#timeLabel").textContent = `${fmt(tReel)} / ${fmt(reelDur(r))}`;
  if (window.tlPlayhead) tlPlayhead();
}

// ---------- 캔버스 조작: 끌기=위치, 휠=확대 ----------
let drag = null;
cv.addEventListener("mousedown", e => {
  const r = reel(); if (!r || !r.clips.length) return;
  const i = selClip >= 0 ? selClip : locate(r, tReel).i; selClip = i;
  const c = r.clips[i]; drag = { x: e.clientX, y: e.clientY, cx: c.x, cy: c.y, i }; cv.style.cursor = "grabbing";
});
window.addEventListener("mousemove", e => {
  if (!drag) return; const r = reel(); const c = r.clips[drag.i];
  const SRC_W = srcInfo(c.src).w, SRC_H = srcInfo(c.src).h;
  const scale = cv.getBoundingClientRect().height / OUT_H; // 화면px -> 완성본px
  const cr = cropRect(c, P.style); const pxPerOut = cr.h / P.style.videoH;
  c.x = Math.max(0, Math.min(1, drag.cx - (e.clientX - drag.x) / scale * pxPerOut / SRC_W));
  c.y = Math.max(0, Math.min(1, drag.cy - (e.clientY - drag.y) / scale * pxPerOut / SRC_H));
  const cr2 = cropRect(c, P.style); c.x = (cr2.x + cr2.w / 2) / SRC_W; c.y = (cr2.y + cr2.h / 2) / SRC_H;
  if (locate(r, tReel).i !== drag.i) seekReel(clipStart(r, drag.i) + 0.01);
  draw();
});
window.addEventListener("mouseup", () => { if (drag) { drag = null; cv.style.cursor = "grab"; changed(false); renderClips(); } });
cv.addEventListener("wheel", e => {
  e.preventDefault(); const r = reel(); if (!r || !r.clips.length) return;
  const i = selClip >= 0 ? selClip : locate(r, tReel).i; const c = r.clips[i];
  c.zoom = Math.max(1, Math.min(3, +(c.zoom * (e.deltaY < 0 ? 1.04 : 1 / 1.04)).toFixed(3)));
  draw(); clearTimeout(cv._wt); cv._wt = setTimeout(() => { changed(false); renderClips(); }, 400);
}, { passive: false });

// ---------- 타임라인: timeline.js ----------

// ---------- 왼쪽 목록 ----------
function renderReelList() {
  const box = $("#reelList"); box.innerHTML = "";
  P.reels.forEach((r, idx) => {
    const d = document.createElement("div"); d.className = "reel" + (r.id === cur ? " on" : "");
    const si = STATUS.indexOf(r.status);
    d.innerHTML = `<div class="t">${idx + 1}. ${esc(r.name || r.title || "(제목 없음)")}</div>
      <div class="m"><span>${esc(r.speaker || "")}</span><span>${reelDur(r).toFixed(0)}초</span><span class="badge s${si}">${r.status}</span></div>`;
    d.onclick = () => { if (playing) stop(); cur = r.id; selClip = -1; tReel = 0; P.current = cur; renderAll(); seekReel(0); };
    box.appendChild(d);
  });
}
$("#addReel").onclick = () => {
  const id = "r" + Date.now().toString(36);
  P.reels.push({ id, name: "새 릴스", speaker: "", title: "제목을 적어주세요", status: "초안", clips: [], look: Object.assign({ exposure: 0, contrast: 1, saturation: 1, warmth: 0 }, CFG.reelLook || {}) });
  cur = id; selClip = -1; tReel = 0; changed();
};
const esc = s => String(s ?? "").replace(/[&<>"]/g, m => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[m]));

// ---------- 오른쪽 탭 ----------
document.querySelectorAll(".tabs button").forEach(b => b.onclick = () => {
  document.querySelectorAll(".tabs button, .tab").forEach(x => x.classList.remove("on"));
  b.classList.add("on"); $("#" + b.dataset.tab).classList.add("on");
});
function field(label, html) { return `<label>${label}</label>${html}`; }
function slider(key, label, min, max, step, val) {
  return `<label>${label} <b data-v="${key}">${val}</b></label><input type="range" data-look="${key}" min="${min}" max="${max}" step="${step}" value="${val}">`;
}
function renderReelTab() {
  const r = reel(); const el = $("#tabReel");
  if (!r) { el.innerHTML = '<div class="empty">왼쪽에서 릴스를 고르거나 새로 만드세요.</div>'; return; }
  el.innerHTML = field("목록 이름", `<input id="fName" value="${esc(r.name)}" style="width:100%">`)
    + field("상단 제목 (영상 위에 고정)", `<input id="fTitle" value="${esc(r.title)}" style="width:100%">`)
    + field("연사", `<input id="fSpeaker" value="${esc(r.speaker)}" style="width:100%">`)
    + field("상태", `<select id="fStatus">${STATUS.map(s => `<option ${s === r.status ? "selected" : ""}>${s}</option>`).join("")}</select>`)
    + `<div class="subHead">색보정 <button id="lookReset">초기화</button></div>`
    + field("색감 프리셋", `<select id="fPreset" style="width:100%">${LOOKS.map(l => `<option value="${l.id}" ${l.id === (r.look.preset || DEFAULT_LOOK) ? "selected" : ""}>${esc(l.name)}</option>`).join("")}</select><div class="hint" style="text-align:left" id="presetDesc"></div>`)
    + slider("exposure", "밝기(노출)", -1, 1, 0.02, r.look.exposure)
    + slider("contrast", "대비", 0.7, 1.5, 0.01, r.look.contrast)
    + slider("saturation", "채도", 0, 2, 0.01, r.look.saturation)
    + slider("warmth", "색온도 (−차갑게 / +따뜻하게)", -3, 3, 0.05, r.look.warmth)
    + `<label><input type="checkbox" id="lookAll"> 이 색보정을 모든 릴스에 똑같이 적용</label>`
    + field("메모", `<textarea id="fMemo" rows="6">${esc(r.memo || "")}</textarea>`)
    + `<div class="subHead">관리</div><div class="row"><button id="dupReel">복제</button><button id="delReel" class="danger">삭제</button></div>`
    + `<div id="exportInfo" style="margin-top:12px;color:#9ab"></div>`;
  const bind = (id, key) => $("#" + id).oninput = e => { r[key] = e.target.value; changed(false); };
  bind("fName", "name"); bind("fTitle", "title"); bind("fSpeaker", "speaker"); bind("fMemo", "memo");
  $("#fStatus").onchange = e => { r.status = e.target.value; changed(false); };
  el.querySelectorAll("[data-look]").forEach(s => s.oninput = e => {
    r.look[s.dataset.look] = +e.target.value; el.querySelector(`[data-v=${s.dataset.look}]`).textContent = e.target.value;
    if ($("#lookAll").checked) P.reels.forEach(x => x.look = Object.assign({}, r.look));
    draw(); clearTimeout(el._t); el._t = setTimeout(() => changed(false), 300);
  });
  $("#lookReset").onclick = () => { r.look = Object.assign({ exposure: 0, contrast: 1, saturation: 1, warmth: 0 }, CFG.reelLook || {}, { preset: r.look.preset }); changed(); };
  const desc = () => { const l = LOOKS.find(x => x.id === (r.look.preset || DEFAULT_LOOK)); $("#presetDesc").textContent = l ? l.desc : ""; };
  desc();
  $("#fPreset").onchange = e => { r.look.preset = e.target.value; if ($("#lookAll").checked) P.reels.forEach(x => x.look = Object.assign({}, r.look)); desc(); changed(false); };
  $("#dupReel").onclick = () => { const n = JSON.parse(JSON.stringify(r)); n.id = "r" + Date.now().toString(36); n.name += " (복제)"; P.reels.splice(P.reels.indexOf(r) + 1, 0, n); cur = n.id; changed(); };
  $("#delReel").onclick = () => { if (!confirm(`"${r.name}" 릴스를 지울까요? (되돌리기로 살릴 수 있어요)`)) return; deletedIds.push(r.id); P.reels = P.reels.filter(x => x !== r); cur = (P.reels[0] || {}).id; changed(); };
  updateExportInfo();
}
function clipText(c) {
  const seg = (T[c.src] || {}).segments || [];
  return seg.flatMap(s => s.words || []).filter(w => w.s >= c.in - 0.05 && w.e <= c.out + 0.05).map(w => w.w).join(" ");
}
function renderClips() {
  const r = reel(); const el = $("#tabClips");
  if (!r) { el.innerHTML = ""; return; }
  if (!r.clips.length) { el.innerHTML = '<div class="empty">아직 클립이 없어요. 아래 받아쓰기에서 줄을 고르고 "선택한 줄로 클립 추가"를 누르세요.</div>'; return; }
  el.innerHTML = r.clips.map((c, i) => `
    <div class="clip ${i === selClip ? "on" : ""}" data-i="${i}">
      <div class="h"><b>${i + 1}. ${c.src} · ${fmtH(c.in)} · ${dur(c).toFixed(2)}초</b>
        <button data-a="go">보기</button><button data-a="up">↑</button><button data-a="down">↓</button><button data-a="split" title="재생 위치에서 자르기">자르기</button><button data-a="del" class="danger">✕</button></div>
      <div class="grid2">
        <span>시작</span><input type="number" step="0.05" data-k="in" value="${c.in.toFixed(2)}"><button data-a="inNow" title="원본 플레이어 위치">원본위치</button>
        <span>끝</span><input type="number" step="0.05" data-k="out" value="${c.out.toFixed(2)}"><button data-a="outNow">원본위치</button>
        <span>볼륨</span><input type="range" min="-12" max="12" step="0.5" data-k="gain" value="${c.gain || 0}"><span>${(c.gain || 0) > 0 ? "+" : ""}${(c.gain || 0).toFixed(1)}dB</span>
        <span>확대</span><input type="range" min="1" max="3" step="0.01" data-k="zoom" value="${c.zoom}"><span>${c.zoom.toFixed(2)}x</span>
        <span>좌우</span><input type="range" min="0" max="1" step="0.005" data-k="x" value="${c.x}"><span></span>
        <span>상하</span><input type="range" min="0" max="1" step="0.005" data-k="y" value="${c.y}"><span></span>
      </div>
      <div class="txt">${esc(clipText(c))}</div>
    </div>`).join("");
  el.querySelectorAll(".clip").forEach(box => {
    const i = +box.dataset.i, c = r.clips[i];
    box.onclick = e => { if (selClip !== i) { selClip = i; el.querySelectorAll(".clip").forEach(b => b.classList.toggle("on", +b.dataset.i === i)); if (!playing) seekReel(clipStart(r, i) + 0.01); } };
    box.querySelectorAll("input").forEach(inp => {
      inp.oninput = () => {
        const k = inp.dataset.k; let v = +inp.value;
        if (k === "in") v = Math.min(v, c.out - 0.1); if (k === "out") v = Math.max(v, c.in + 0.1);
        c[k] = v; if (k === "zoom") inp.nextElementSibling.textContent = v.toFixed(2) + "x";
        if (k === "gain") { inp.nextElementSibling.textContent = (v > 0 ? "+" : "") + v.toFixed(1) + "dB"; if (playing && playI === i) applyClipGain(r, i); }
        if (k === "in" || k === "out") { seekReel(clipStart(r, i) + (k === "out" ? dur(c) - 0.05 : 0.01)); renderTimeline(); }
        draw(); clearTimeout(box._t); box._t = setTimeout(() => changed(false), 300);
      };
      inp.onchange = () => { if (inp.dataset.k === "in" || inp.dataset.k === "out") renderClips(); };
    });
    box.querySelectorAll("button[data-a]").forEach(b => b.onclick = ev => {
      ev.stopPropagation(); const a = b.dataset.a; const sv = $("#srcVideo");
      if (a === "go") { selClip = i; seekReel(clipStart(r, i) + 0.01); renderClips(); return; }
      if (a === "up" && i > 0) [r.clips[i - 1], r.clips[i]] = [r.clips[i], r.clips[i - 1]], selClip = i - 1;
      if (a === "down" && i < r.clips.length - 1) [r.clips[i + 1], r.clips[i]] = [r.clips[i], r.clips[i + 1]], selClip = i + 1;
      if (a === "del") { r.clips.splice(i, 1); selClip = -1; }
      if (a === "split") {
        const L = locate(r, tReel); if (L.i !== i || L.ts <= c.in + 0.1 || L.ts >= c.out - 0.1) { alert("재생 위치를 이 클립 안에 두고 누르세요."); return; }
        splitClip(r, i, L.ts);
      }
      if (a === "inNow") { if (sv.dataset.src !== c.src) return alert("원본 플레이어를 " + c.src + "로 바꾸세요"); c.in = Math.min(sv.currentTime, c.out - 0.1); }
      if (a === "outNow") { if (sv.dataset.src !== c.src) return alert("원본 플레이어를 " + c.src + "로 바꾸세요"); c.out = Math.max(sv.currentTime, c.in + 0.1); }
      changed(); seekReel(Math.min(tReel, reelDur(r)));
    });
  });
}
function renderSubs() {
  const r = reel(); const el = $("#tabSubs");
  if (!r || !r.clips.length) { el.innerHTML = '<div class="empty">클립을 먼저 추가하세요.</div>'; return; }
  el.innerHTML = `<div class="hint" style="text-align:left">시간은 원본 초. 위 칸 한글, 아래 칸 영어. *별표*는 쓰지 않아도 돼요.</div>` + r.clips.map((c, i) => `
    <div class="subHead">${i + 1}번 클립 <span><button data-i="${i}" data-a="auto">받아쓰기로 다시 만들기</button> <button data-i="${i}" data-a="add">+ 줄</button></span></div>
    ${c.subs.map((s, j) => `<div class="sub" data-i="${i}" data-j="${j}">
      <input type="number" step="0.05" data-k="s" value="${s.s.toFixed(2)}"><input class="k" data-k="ko" value="${esc(s.ko)}"><button data-a="del" class="danger">✕</button>
      <input type="number" step="0.05" data-k="e" value="${s.e.toFixed(2)}"><input class="e" data-k="en" value="${esc(s.en || "")}" placeholder="English"><button data-a="seek" title="여기로 이동">▶</button>
    </div>`).join("")}`).join("");
  el.querySelectorAll(".sub").forEach(row => {
    const c = r.clips[+row.dataset.i], s = c.subs[+row.dataset.j];
    row.querySelectorAll("input").forEach(inp => inp.oninput = () => {
      const k = inp.dataset.k; s[k] = (k === "s" || k === "e") ? +inp.value : inp.value;
      draw(); clearTimeout(row._t); row._t = setTimeout(() => changed(false), 400);
    });
    row.querySelector("[data-a=del]").onclick = () => { c.subs.splice(+row.dataset.j, 1); changed(); };
    row.querySelector("[data-a=seek]").onclick = () => { seekReel(clipStart(r, +row.dataset.i) + Math.max(0, s.s - c.in) + 0.02); };
    row.querySelector(".k").onfocus = () => { if (!playing) seekReel(clipStart(r, +row.dataset.i) + Math.max(0, s.s - c.in) + 0.02); };
  });
  el.querySelectorAll(".subHead button").forEach(b => b.onclick = () => {
    const c = r.clips[+b.dataset.i];
    if (b.dataset.a === "auto") { if (c.subs.length && !confirm("이 클립의 자막을 받아쓰기로 새로 만들까요?")) return; c.subs = autoSubs(c); }
    else { const last = c.subs[c.subs.length - 1]; const s0 = last ? last.e : c.in; c.subs.push({ s: s0, e: Math.min(c.out, s0 + 2), ko: "", en: "" }); }
    changed();
  });
}
function renderStyle() {
  const S = P.style; const el = $("#tabStyle");
  const num = (k, l) => `<div class="grid2" style="grid-template-columns:150px 1fr"><span>${l}</span><input type="number" step="any" data-s="${k}" value="${S[k] ?? ""}"></div>`;
  el.innerHTML = `<div class="hint" style="text-align:left">모든 릴스에 똑같이 적용됩니다. 숫자는 완성본(1080×1920) 픽셀.</div>`
    + `<div class="subHead">제목</div>` + num("titleSize", "글자 크기") + num("titleY", "세로 위치")
    + `<div class="subHead">영상</div>` + num("videoY", "위쪽 여백") + num("videoH", "영상 높이 (1080=정사각형)")
    + `<div class="subHead">자막</div>` + num("koSize", "한글 크기") + num("koY", "한글 위치") + num("enSize", "영어 크기") + num("enY", "영어 위치") + num("outline", "테두리 두께") + num("outlineAlpha", "테두리 진하기(0~1)") + num("spacing", "자간")
    + `<label><input type="checkbox" data-c="showEn" ${S.showEn ? "checked" : ""}> 영어 자막 보이기</label>`
    + `<div class="subHead">이름·소속 카드</div><label><input type="checkbox" data-c="nameCard" ${S.nameCard ? "checked" : ""}> 영상 아래에 연사 이름 보이기</label>` + num("nameSize", "글자 크기") + num("nameY", "세로 위치")
    + `<div class="subHead">로고</div><label><input type="checkbox" data-c="logo" ${S.logo ? "checked" : ""}> 로고 보이기${CFG.hasLogo ? "" : " (로고 파일 없음)"}</label>` + num("logoX", "가로 위치") + num("logoY", "세로 위치")
    + `<div class="row" style="margin-top:12px"><button id="styleReset">레퍼런스 값으로 되돌리기</button></div>`;
  el.querySelectorAll("[data-s]").forEach(i => i.oninput = () => { S[i.dataset.s] = +i.value; draw(); clearTimeout(el._t); el._t = setTimeout(() => changed(false), 400); });
  el.querySelectorAll("[data-c]").forEach(i => i.onchange = () => { S[i.dataset.c] = i.checked; changed(false); });
  $("#styleReset").onclick = () => { P.style = Object.assign({}, DEFAULT_STYLE); changed(); };
}
function renderAll() { renderReelList(); renderReelTab(); renderClips(); renderSubs(); renderStyle(); renderTimeline(); markUsed(); draw(); }

// ---------- 자동 자막 ----------
function autoSubs(c) {
  const words = ((T[c.src] || {}).segments || []).flatMap(s => s.words || []).filter(w => w.s >= c.in - 0.05 && w.s < c.out);
  const out = []; let cur = [];
  const flush = () => { if (cur.length) out.push({ s: Math.max(c.in, cur[0].s), e: 0, ko: cur.map(w => w.w).join(" "), en: "" }); cur = []; };
  words.forEach((w, i) => {
    const len = cur.map(x => x.w).join("").length;
    const gap = cur.length ? w.s - cur[cur.length - 1].e : 0;
    if (cur.length && (len + w.w.length > 14 || gap > 0.45)) flush();
    cur.push(w);
    if (/[.?!]$/.test(w.w)) flush();
  });
  flush();
  out.forEach((s, i) => { s.ko = s.ko.replace(/[.,]$/, ""); s.e = i + 1 < out.length ? out[i + 1].s : c.out; });
  return out;
}

// ---------- 원본 + 받아쓰기 ----------
const sv = $("#srcVideo"); let markIn = null, markOut = null, selA = -1, selB = -1;
sv.addEventListener("play", () => { if (playing) stop(); });  // 원본을 틀면 릴스는 멈춤(겹쳐 들리지 않게)
function setSource(src) {
  sv.dataset.src = src; sv.src = mediaUrl(src); $("#srcSel").value = src; renderTranscript();
}
$("#srcSel").onchange = e => setSource(e.target.value);
function updMarks() { $("#markLabel").textContent = `IN ${markIn == null ? "–" : fmtH(markIn) + "." + String(Math.floor(markIn % 1 * 10))} / OUT ${markOut == null ? "–" : fmtH(markOut) + "." + String(Math.floor(markOut % 1 * 10))}`; }
$("#markIn").onclick = () => { markIn = sv.currentTime; updMarks(); };
$("#markOut").onclick = () => { markOut = sv.currentTime; updMarks(); };
function addClip(src, a, b) {
  let r = reel(); if (!r) { $("#addReel").onclick(); r = reel(); }
  const c = { src, in: +a.toFixed(3), out: +b.toFixed(3), zoom: 1, x: 0.5, y: 0.5, subs: [] };
  c.subs = autoSubs(c); r.clips.push(c); selClip = r.clips.length - 1; changed(); seekReel(clipStart(r, selClip) + 0.01);
}
$("#addClipBtn").onclick = () => {
  if (markIn == null || markOut == null || markOut <= markIn) return alert("원본에서 IN과 OUT을 먼저 찍어주세요 (I, O 키).");
  addClip(sv.dataset.src, markIn, markOut);
};
$("#addSelBtn").onclick = () => {
  const segs = (T[sv.dataset.src] || {}).segments || []; if (selA < 0) return alert("받아쓰기 줄을 클릭(범위는 Shift+클릭)해서 고르세요.");
  const a = Math.min(selA, selB), b = Math.max(selA, selB);
  const mc = new Set(((P && P.mcLines) || {})[sv.dataset.src] || []);
  let runA = -1;
  for (let i = a; i <= b + 1; i++) {
    const ok = i <= b && !mc.has(i + 1);
    if (ok && runA < 0) runA = i;
    if (!ok && runA >= 0) { addClip(sv.dataset.src, Math.max(0, segs[runA].start - 0.15), segs[i - 1].end + 0.25); runA = -1; }
  }
};
function renderTranscript() {
  const src = sv.dataset.src, box = $("#transcript"); const segs = (T[src] || {}).segments;
  if (!segs || !segs.length) { box.innerHTML = '<div class="empty">받아쓰기를 준비하는 중입니다… (끝나면 자동으로 나타나요)</div>'; return; }
  const q = $("#search").value.trim(); let n = 0;
  const chapters = ((P && P.chapters) || {})[src] || [];
  const mc = new Set(((P && P.mcLines) || {})[src] || []); const showMc = $("#showMc").checked;
  box.innerHTML = segs.map((s, i) => {
    if (mc.has(i + 1) && !showMc) return "";
    const ch = chapters.filter(c => c.at >= (i ? segs[i - 1].start : -1) && c.at < s.start + 0.01).map(c => `<div class="chapter">${esc(c.name)}</div>`).join("");
    let t = esc(s.text); if (q) { if (s.text.includes(q)) { n++; t = t.split(esc(q)).join(`<mark>${esc(q)}</mark>`); } else if (q.length) return ch; }
    return `${ch}<div class="seg${mc.has(i + 1) ? " mc" : ""}" data-i="${i}"><span class="tc">${fmtH(s.start)}</span><span>${t}</span></div>`;
  }).join("");
  $("#searchCount").textContent = q ? n + "곳" : `${segs.length}줄`;
  markUsed(); highlightSel();
}
function markUsed() {
  const src = sv.dataset.src; const segs = (T[src] || {}).segments || [];
  const used = P ? P.reels.flatMap(r => r.clips.filter(c => c.src === src)) : [];
  document.querySelectorAll("#transcript .seg").forEach(d => { const s = segs[+d.dataset.i]; d.classList.toggle("used", used.some(c => s.start < c.out && s.end > c.in)); });
}
function highlightSel() {
  const a = Math.min(selA, selB), b = Math.max(selA, selB);
  document.querySelectorAll("#transcript .seg").forEach(d => { const i = +d.dataset.i; d.classList.toggle("sel", selA >= 0 && i >= a && i <= b); });
}
$("#transcript").addEventListener("click", e => {
  const d = e.target.closest(".seg"); if (!d) return; const i = +d.dataset.i; const s = T[sv.dataset.src].segments[i];
  if (e.shiftKey && selA >= 0) selB = i; else { selA = selB = i; sv.currentTime = s.start; }
  markIn = T[sv.dataset.src].segments[Math.min(selA, selB)].start - 0.15; markOut = T[sv.dataset.src].segments[Math.max(selA, selB)].end + 0.25; updMarks();
  highlightSel();
});
$("#showMc").onchange = renderTranscript;
$("#search").oninput = () => { clearTimeout(renderTranscript._t); renderTranscript._t = setTimeout(renderTranscript, 200); };
sv.addEventListener("timeupdate", () => {
  const segs = (T[sv.dataset.src] || {}).segments || []; const t = sv.currentTime;
  const i = segs.findIndex(s => t >= s.start && t < s.end);
  document.querySelectorAll("#transcript .seg.cur").forEach(d => d.classList.remove("cur"));
  if (i >= 0) { const d = $(`#transcript .seg[data-i="${i}"]`); if (d) { d.classList.add("cur"); if (!sv.paused) d.scrollIntoView({ block: "nearest" }); } }
});

// ---------- 내보내기 ----------
$("#exportBtn").onclick = async () => {
  const r = reel(); if (!r || !r.clips.length) return alert("클립이 있는 릴스를 고르세요.");
  await save();
  const res = await (await fetch("/api/export", { method: "POST", body: JSON.stringify({ id: r.id }) })).json();
  if (!res.ok) alert(res.msg); updateExportInfo();
};
let status = {};
async function poll() {
  try {
    status = await (await fetch("/api/status")).json();
    const SS = status.sources || {}, ids = SRCS().filter(n => SS[n]);
    const wait = ids.filter(n => !SS[n].proxy || !SS[n].transcript).map(n => `${n} ${SS[n].proxy ? "영상✓" : SS[n].draft ? "임시영상" : SS[n].proxy_partial ? "영상 변환중" : "영상 대기"} ${SS[n].transcript ? "받아쓰기✓" : "받아쓰기 대기"}`);
    // 원본이 많으면 한 줄 요약(예전에는 원본마다 상태를 늘어놓아 머리줄이 넘쳤다). 자세한 것은 마우스를 올리면 보인다
    const nP = ids.filter(n => SS[n].proxy).length, nT = ids.filter(n => SS[n].transcript).length, conv = ids.filter(n => !SS[n].proxy && SS[n].proxy_partial);
    $("#srcStatus").textContent = wait.length ? `원본 ${ids.length}개 · 영상 ${nP}/${ids.length} · 받아쓰기 ${nT}/${ids.length}` + (conv.length ? ` · 변환 중 ${conv.join(", ")}` : "") : `원본 ${ids.length}개 준비 완료`;
    $("#srcStatus").title = wait.join("\n");
    for (const n of ids) if (SS[n].transcript && !T[n]) { T[n] = await (await fetch("/api/transcript/" + encodeURIComponent(n))).json(); if (sv.dataset.src === n) renderTranscript(); renderClips(); renderTimeline(); }
    // 프록시가 새로 생기면(임시본 -> 정식) 영상 주소를 바꿔 다시 읽게 한다
    for (const n of ids) for (const kind of ["draft", "proxy"]) if (SS[n][kind] && !poll[kind + n]) {
      poll[kind + n] = 1;
      if (!poll.started) continue;   // 처음 열 때 이미 있던 것은 그대로 쓴다
      Object.entries(pool).forEach(([k, v]) => { if (k.startsWith(n + "_")) v.src = mediaUrl(n, kind + "-dn"); });
      if (sv.dataset.src === n) { const t = sv.currentTime; sv.src = mediaUrl(n, kind + "-dn"); sv.currentTime = t; }
    }
    poll.started = 1;
    if (status.project_mtime > knownMtime + 0.01 && !dirty && !saveTimer_pending()) {
      // 바깥(Claude)에서 project.json 이 바뀜 -> 다시 불러온다
      const keep = cur; if (playing) stop(); await load(); if (P.reels.find(r => r.id === keep)) { cur = keep; renderAll(); }
      $("#saveState").textContent = "새 내용 불러옴 " + new Date().toLocaleTimeString();
    }
    updateExportInfo();
  } catch (e) { $("#srcStatus").textContent = "⚠ 서버 연결 끊김"; }
  setTimeout(poll, 4000);
}
function updateExportInfo() {
  const el = $("#exportInfo"); if (!el || !reel()) return; const j = (status.jobs || {})[reel().id];
  if (!j) { el.innerHTML = ""; return; }
  const hms = s => new Date(s * 1000).toTimeString().slice(0, 8), span = s => (s >= 60 ? Math.floor(s / 60) + "분 " : "") + Math.round(s % 60) + "초";
  if (j.state === "running") {
    const p = j.progress || 0, el2 = Date.now() / 1000 - (j.started || Date.now() / 1000);
    const eta = p >= 3 ? (j.started + el2 * 100 / p) : null;   // 지금까지 빠르기로 짐작
    el.textContent = `내보내는 중… ${p}%` + (eta ? ` · 완료 예정 ${hms(eta)} (약 ${span(Math.max(0, eta - Date.now() / 1000))} 남음)` : " · 완료 시간 계산 중");
  }
  else if (j.state === "done") el.innerHTML = (j.ended ? `<b>${hms(j.ended)} 완료</b> (걸린 시간 ${span(j.ended - j.started)}) · ` : "") + `내보내기 완료: <a href="/media/out/${encodeURIComponent((j.out || "").split(/[\\/]/).pop())}" target="_blank" style="color:#d9a21b">${esc((j.out || "").split(/[\\/]/).pop())}</a> (완성 폴더)`;
  else el.textContent = "⚠ 내보내기 실패 — 작업/export_logs 확인";
}

// ---------- 단축키 ----------
// 스페이스바: 마지막으로 만진 쪽(릴스 미리보기 / 아래 원본)을 재생·일시정지
let activePlayer = "reel";
document.addEventListener("mousedown", e => { activePlayer = e.target.closest("#sourcePane") ? "src" : (e.target.closest("main") ? "reel" : activePlayer); }, true);
document.addEventListener("mouseup", e => { const b = e.target.closest("button, input[type=range], input[type=checkbox], select"); if (b && b.tagName !== "SELECT") b.blur(); });
const isTyping = el => el && (el.tagName === "TEXTAREA" || (el.tagName === "INPUT" && !["range", "checkbox", "button"].includes(el.type)));
window.addEventListener("keydown", e => {
  if (e.code !== "Space" || isTyping(e.target)) return;
  e.preventDefault(); e.stopPropagation();
  if (e.repeat) return;
  if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
  if (activePlayer === "src") { if (playing) stop(); sv.paused ? sv.play() : sv.pause(); }
  else { if (!sv.paused) sv.pause(); playing ? stop() : play(); }
}, true);
window.addEventListener("keyup", e => { if (e.code === "Space" && !isTyping(e.target)) e.preventDefault(); }, true);
window.addEventListener("keydown", e => {
  if (e.target.matches("input, textarea, select")) return;
  if (e.key === "i" || e.key === "I") $("#markIn").onclick();
  if (e.key === "o" || e.key === "O") $("#markOut").onclick();
  if ((e.ctrlKey || e.metaKey) && e.key === "z") { e.preventDefault(); undo(); }
  if (e.key === "ArrowLeft") { stop(); seekReel(tReel - (e.shiftKey ? 1 : 1 / 30)); }
  if (e.key === "ArrowRight") { stop(); seekReel(tReel + (e.shiftKey ? 1 : 1 / 30)); }
});
$("#playBtn").onclick = () => { activePlayer = "reel"; playing ? stop() : play(); };
$("#undoBtn").onclick = undo;
function saveTimer_pending() { return dirty; }
window.addEventListener("beforeunload", () => { if (dirty) fetch("/api/project", { method: "POST", body: JSON.stringify(P), keepalive: true }); });

Promise.all([document.fonts.load("600 40px PTD"), document.fonts.load("700 40px NSN")]).then(() => draw());
async function boot() {
  CFG = Object.assign(CFG, await (await fetch("/api/config")).json());
  DEFAULT_STYLE = Object.assign({}, DEFAULT_STYLE, CFG.style || {}); DEFAULT_LOOK = CFG.defaultLook || DEFAULT_LOOK; XF = (CFG.audioXfade ?? 1) / (CFG.fps || 29.97);
  document.title = CFG.name + " · 릴스 편집기"; $("#appName").textContent = CFG.name + " · 릴스 편집기";
  const mm = d => d >= 60 ? Math.round(d / 60) + "분" : Math.round(d) + "초";
  $("#srcSel").innerHTML = CFG.sources.map(s => `<option value="${esc(s.id)}">${esc(s.id)}${s.label ? " (" + esc(s.label) + " · " + mm(s.duration) + ")" : " (" + mm(s.duration) + ")"}</option>`).join("");
  $("#mcLabel").textContent = CFG.mcLabel + " 줄도 보기";
  if (CFG.hasLogo) logoImg.src = "/media/logo";
  LOOKS = await (await fetch("looks.json")).json();
  if (CFG.sources.length) setSource(CFG.sources[0].id);
  await load(); poll(); seekReel(0);
}
boot();

// ---------- dB 게이지 + 듣기 볼륨 ----------
(function meterLoop() {
  const cvm = $("#meter"); const g = cvm.getContext("2d"); const buf = new Float32Array(2048); let hold = -60, holdT = 0, show = -60, avg = -60;
  const xOf = db => Math.max(0, Math.min(1, (db + 48) / 48)) * cvm.width;
  function frame(ts) {
    let peak = -60, rms = -60;
    if (METER && (playing || !$("#srcVideo").paused)) { METER.getFloatTimeDomainData(buf); let m = 0, q = 0; for (const v of buf) { const a = Math.abs(v); if (a > m) m = a; q += v * v; } peak = m > 0 ? 20 * Math.log10(m) : -60; rms = q > 0 ? 10 * Math.log10(q / buf.length) : -60; }
    avg = rms > -59 ? (avg < -59 ? rms : avg * 0.97 + rms * 0.03) : (playing || !$("#srcVideo").paused ? avg : -60);  // 약 0.5초 평균
    show = peak > show ? peak : show - 0.8;  // 떨어질 때는 천천히
    if (peak > hold || ts - holdT > 1500) { hold = peak; holdT = ts; }
    const W = cvm.width, H = cvm.height; g.clearRect(0, 0, W, H); g.fillStyle = "#0b0c0e"; g.fillRect(0, 0, W, H);
    const grd = g.createLinearGradient(0, 0, W, 0); grd.addColorStop(0, "#2fbf71"); grd.addColorStop(xOf(-12) / W, "#2fbf71"); grd.addColorStop(xOf(-6) / W, "#d9a21b"); grd.addColorStop(xOf(-1) / W, "#ff4d4d");
    g.fillStyle = grd; g.fillRect(0, 2, xOf(show), H - 4);
    g.fillStyle = hold >= -1 ? "#ff4d4d" : "#fff"; g.fillRect(xOf(hold) - 1, 0, 2, H);
    g.fillStyle = "#ffffff55"; for (const d of [-36, -24, -12, -6, -3]) g.fillRect(xOf(d), 0, 1, H);
    g.fillStyle = "#ffffff"; if (avg > -59) g.fillRect(xOf(avg) - 1, H - 4, 3, 4);  // 파란 점 = 평균
    $("#meterVal").textContent = avg > -59 ? "평균 " + avg.toFixed(1) + " · 최고 " + hold.toFixed(1) + " dB" : "– dB";
    $("#meterVal").style.color = avg >= 0 ? "#ff6b6b" : "#ecd9a0";
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  const vol = $("#monVol"); vol.value = monVol(); $("#monVolVal").textContent = Math.round(monVol() * 100) + "%";
  vol.oninput = () => { localStorage.setItem("monVol", vol.value); if (MON) MON.gain.value = +vol.value; $("#monVolVal").textContent = Math.round(vol.value * 100) + "%"; };
})();
