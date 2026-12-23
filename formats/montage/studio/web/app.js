/* Morning Montage — 릴스 스튜디오
   미리보기 공식은 studio/render.py · studio/look.py 와 같다(cropRect, 색 GLSL, 자막 anchor=ms). 한쪽을 고치면 다른 쪽도. */
"use strict";
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const LOOK_DEFAULT = { exposure: 0, temp: 0.2, tint: 0, look: 0.75, contrast: 1.0, shadows: 0.02, highlights: -0.09, saturation: 0.95 };
const LOOK_KEYS = Object.keys(LOOK_DEFAULT);
const REEL_COLORS = ["var(--r1)", "var(--r2)", "var(--r3)", "var(--r4)", "var(--r5)"];
const FPS = 30;

const S = {
  project: null, sources: {}, ri: 0, t: 0, playing: false, loop: false,
  sel: null,            // {kind:'shot'|'cell'|'text', uid}
  tab: "shot", colorScope: "shot", binFilter: "all",
  mtime: 0, saveTimer: null, saving: false, pending: false,
  undo: [], redo: [], refMode: false, wipe: 0.5, safe: false, pps: 70,
  stab: {}, renderState: {}, waveCache: {},
  snap: true, beats: {}, before: 0, mon: { id: null, mark: null },
};
const reel = () => S.project.reels[S.ri];

/* ───────── 저장 · 되돌리기 ───────── */
function snapshot() { return JSON.stringify(S.project); }
function mutate(fn, opts = {}) {
  if (!opts.noUndo) { S.undo.push(snapshot()); if (S.undo.length > 150) S.undo.shift(); S.redo = []; }
  fn();
  scheduleSave();
  if (!opts.quiet) refreshAll(); else { drawTimelinePositions(); }
}
function scheduleSave() {
  S.pending = true; setSave("saving", "저장 중…");
  clearTimeout(S.saveTimer);
  S.saveTimer = setTimeout(saveNow, 350);
}
async function saveNow() {
  if (S.saving) { S.saveTimer = setTimeout(saveNow, 200); return; }
  S.saving = true;
  try {
    const r = await fetch("/api/project", { method: "PUT", headers: { "Content-Type": "application/json" }, body: snapshot() });
    const j = await r.json();
    if (!j.ok) throw new Error("save");
    S.mtime = j.mtime; S.pending = false;
    setSave("ok", `자동 저장됨 ${j.time}`);
  } catch (e) { setSave("err", "저장 실패 — 서버를 확인하세요"); }
  S.saving = false;
}
function setSave(cls, txt) { const el = $("#saveState"); el.className = "save-state " + (cls === "ok" ? "" : cls); $("span", el).textContent = txt; }
function undo() { if (!S.undo.length) return; S.redo.push(snapshot()); S.project = JSON.parse(S.undo.pop()); scheduleSave(); refreshAll(); toast("되돌렸어요"); }
function redo() { if (!S.redo.length) return; S.undo.push(snapshot()); S.project = JSON.parse(S.redo.pop()); scheduleSave(); refreshAll(); toast("다시 적용했어요"); }

async function pollExternal() {
  try {
    const j = await (await fetch("/api/mtime")).json();
    if (j.mtime > S.mtime + 0.001 && !S.pending && !S.saving) {
      const p = await (await fetch("/api/project")).json();
      S.project = p.project; S.mtime = p.mtime;
      if (S.ri >= S.project.reels.length) S.ri = 0;
      refreshAll(); toast("터미널에서 바뀐 내용을 불러왔어요");
    }
  } catch (e) { setSave("err", "서버 연결 끊김"); }
  try {
    const rs = await (await fetch("/api/render_status")).json();
    S.renderState = rs; renderTabs(); if (S.tab === "reel") renderRenderBox();
  } catch (e) {}
}

function toast(msg) { const t = $("#toast"); t.textContent = msg; t.classList.add("on"); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove("on"), 1800); }

/* ───────── 공식 (render.py 와 같음) ───────── */
function cropRect(sw, sh, dw, dh, x, y, zoom) {
  const s0 = Math.max(dw / sw, dh / sh);
  let cw = dw / (s0 * zoom), ch = dh / (s0 * zoom);
  cw = Math.min(cw, sw); ch = Math.min(ch, sh);
  const cx = Math.min(Math.max(x * sw, cw / 2), sw - cw / 2);
  const cy = Math.min(Math.max(y * sh, ch / 2), sh - ch / 2);
  return [cx - cw / 2, cy - ch / 2, cw, ch];
}
function lookFor(item) {
  const p = { ...LOOK_DEFAULT };
  for (const layer of [S.project.color, reel().color, item && item.color]) if (layer) for (const k of LOOK_KEYS) if (layer[k] != null) p[k] = +layer[k];
  return p;
}
function cells(r) {
  const g = r.grid; if (!g) return [];
  const xs = g.cols.map(c => Math.round(c * r.w)), ys = g.rows.map(v => Math.round(v * r.h));
  const out = {};
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) out[`${i}${j}`] = [xs[j], ys[i], xs[j + 1] - xs[j], ys[i + 1] - ys[i]];
  return out;
}

/* ───────── WebGL ───────── */
const gl = $("#gl").getContext("webgl", { preserveDrawingBuffer: true, premultipliedAlpha: false });
const VS = `attribute vec2 p; attribute vec2 uv; varying vec2 v; void main(){ v=uv; gl_Position=vec4(p,0.,1.); }`;
const FS = `precision highp float; varying vec2 v; uniform sampler2D tex; uniform sampler2D lut; uniform float raw;
const float N=33.;
vec3 lutAt(vec2 rg, float b){ vec2 uv=vec2((b*N+rg.x*(N-1.)+.5)/(N*N),(rg.y*(N-1.)+.5)/N); return texture2D(lut,uv).rgb; }
vec3 base(vec3 c){ c=clamp(c,0.,1.); float bz=c.b*(N-1.); float b0=floor(min(bz,N-2.)); float fb=bz-b0; return mix(lutAt(c.rg,b0),lutAt(c.rg,b0+1.),fb); }
uniform float exposure,temp,tint,look,contrast,shadows,highlights,saturation;
const vec3 W=vec3(.2126,.7152,.0722);
vec3 roll(vec3 c){ const float k=.82; vec3 o=max(c-k,0.); vec3 t=(exp(2.*o/(1.-k))-1.)/(exp(2.*o/(1.-k))+1.); return mix(c,k+(1.-k)*t,step(k,c)); }
void main(){ vec3 c=texture2D(tex,v).rgb;
 if(raw<.5) c+=exposure*.07695;
 c=base(c);
 if(raw<.5){
  float L0=dot(c,W);
  c*=vec3(1.+.12*temp,1.-.05*tint,1.-.12*temp);
  c*=L0/max(dot(c,W),1e-4);
  float L=clamp(dot(c,W),0.,1.);
  float hl=smoothstep(.65,1.,L);
  c+=look*(vec3(.035,.012,-.045)*(1.-L)+vec3(.06,.02,-.06)*(L*(1.-L)*2.))*(1.-hl);
  float Lb=dot(c,W);
  float Lc=.45+(Lb-.45)*contrast;
  float lc=clamp(Lc,0.,1.); Lc+=shadows*(1.-lc)*(1.-lc);
  lc=clamp(Lc,0.,1.); Lc+=highlights*lc*lc;
  Lc=max(Lc,0.);
  c*=clamp(Lc/max(Lb,1e-3),0.,4.);
  float L2=dot(c,W); float s=saturation*(1.-.9*smoothstep(.55,1.,L2));
  c=max(L2+(c-L2)*s,0.);
  float m=max(c.r,max(c.g,c.b)); const float k=.8;
  if(m>k){ float e=exp(min(2.*(m-k)/(1.-k),40.)); c*=(k+(1.-k)*(e-1.)/(e+1.))/m; }
  c=clamp(c,0.,1.); }
 gl_FragColor=vec4(c,1.); }`;
function sh(type, src) { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(s)); return s; }
const prog = gl.createProgram(); gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(prog); gl.useProgram(prog);
const buf = gl.createBuffer();
const aP = gl.getAttribLocation(prog, "p"), aUV = gl.getAttribLocation(prog, "uv");
const U = {}; for (const k of ["tex", "lut", "raw", ...LOOK_KEYS]) U[k] = gl.getUniformLocation(prog, k);
const lutTex = gl.createTexture();
(async () => {
  const txt = await (await fetch("/media/lut/sony_lc709a.cube")).text();
  const nums = txt.split(/\n/).filter(l => /^[-\d.]/.test(l.trim())).map(l => l.trim().split(/\s+/).map(Number));
  const N = 33, px = new Uint8Array(N * N * N * 4);
  for (let b = 0; b < N; b++) for (let g = 0; g < N; g++) for (let r = 0; r < N; r++) {
    const v = nums[r + g * N + b * N * N], o = (g * N * N + b * N + r) * 4;
    px[o] = Math.round(Math.min(1, Math.max(0, v[0])) * 255); px[o + 1] = Math.round(Math.min(1, Math.max(0, v[1])) * 255); px[o + 2] = Math.round(Math.min(1, Math.max(0, v[2])) * 255); px[o + 3] = 255;
  }
  gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, lutTex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, N * N, N, 0, gl.RGBA, gl.UNSIGNED_BYTE, px);
  for (const [k, v] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  gl.activeTexture(gl.TEXTURE0);
})();
const texCache = new Map();
function texFor(key) {
  let t = texCache.get(key);
  if (!t) { t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    for (const [k, v] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    texCache.set(key, t); }
  return t;
}
function drawVideo(el, key, dest, uvRect, look, raw = false, scissor = null) {
  if (!el || el.readyState < 2 || !el.videoWidth) return false;
  gl.useProgram(prog);
  const cw = gl.canvas.width, ch = gl.canvas.height;
  const t = texFor(key); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t);
  try { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, el); } catch (e) { return false; }
  const [x, y, w, h] = dest; const x0 = x / cw * 2 - 1, x1 = (x + w) / cw * 2 - 1, y0 = 1 - y / ch * 2, y1 = 1 - (y + h) / ch * 2;
  const [u0, v0, u1, v1] = uvRect;
  const d = new Float32Array([x0, y0, u0, v0, x1, y0, u1, v0, x0, y1, u0, v1, x1, y1, u1, v1]);
  gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, d, gl.STREAM_DRAW);
  gl.enableVertexAttribArray(aP); gl.vertexAttribPointer(aP, 2, gl.FLOAT, false, 16, 0);
  gl.enableVertexAttribArray(aUV); gl.vertexAttribPointer(aUV, 2, gl.FLOAT, false, 16, 8);
  gl.uniform1i(U.tex, 0); gl.uniform1i(U.lut, 1); gl.uniform1f(U.raw, raw ? 1 : 0);
  gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, lutTex); gl.activeTexture(gl.TEXTURE0);
  for (const k of LOOK_KEYS) gl.uniform1f(U[k], look ? look[k] : 0);
  if (scissor) { gl.enable(gl.SCISSOR_TEST); gl.scissor(scissor[0], ch - scissor[1] - scissor[3], scissor[2], scissor[3]); }
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  gl.disable(gl.SCISSOR_TEST);
  return true;
}

/* ───────── 렌즈 필터 (render.py 와 같은 공식, 값은 studio/filters.json) ───────── */
let FILTERS = { types: {}, order: [], strengths: [] };
fetch("/media/studio/filters.json").then(r => r.json()).then(j => { FILTERS = j; if (S.project) renderInspector(); });
const PVS = `attribute vec2 p; varying vec2 v; void main(){ v=p*.5+.5; gl_Position=vec4(p,0.,1.); }`;
const PFS = `precision highp float; varying vec2 v; uniform sampler2D t0,t1,t2,t3; uniform int mode; uniform vec2 dir; uniform float thr,bloom,lift,soft; uniform vec3 tint;
void main(){
 if(mode==0){ vec3 c=texture2D(t0,v).rgb; vec3 h=clamp((c-thr)/(1.-thr),0.,1.); gl_FragColor=vec4(h*h,1.); }
 else if(mode==1){ gl_FragColor=vec4(texture2D(t0,v).rgb,1.); }
 else if(mode==2){ vec3 a=vec3(0.); float ws=0.; for(int i=-12;i<=12;i++){ float x=float(i)/4.; float w=exp(-.5*x*x); a+=w*texture2D(t0,v+dir*x).rgb; ws+=w; } gl_FragColor=vec4(a/ws,1.); }
 else { vec3 c=texture2D(t0,v).rgb, S=texture2D(t1,v).rgb, B=texture2D(t2,v).rgb, F=texture2D(t3,v).rgb;
  vec3 m=mix(c,S,soft); vec3 bb=clamp(bloom*tint*B,0.,1.); vec3 o=1.-(1.-m)*(1.-bb)+lift*F*(1.-c);
  const float k=.82; vec3 ov=max(o-k,0.); vec3 e=exp(2.*ov/(1.-k)); vec3 t=(e-1.)/(e+1.); o=mix(o,k+(1.-k)*t,step(k,o));
  gl_FragColor=vec4(clamp(o,0.,1.),1.); } }`;
const pprog = gl.createProgram(); gl.attachShader(pprog, sh(gl.VERTEX_SHADER, PVS)); gl.attachShader(pprog, sh(gl.FRAGMENT_SHADER, PFS)); gl.linkProgram(pprog);
const PU = {}; for (const k of ["t0", "t1", "t2", "t3", "mode", "dir", "thr", "bloom", "lift", "soft", "tint"]) PU[k] = gl.getUniformLocation(pprog, k);
const pA = gl.getAttribLocation(pprog, "p"), pbuf = gl.createBuffer();
gl.bindBuffer(gl.ARRAY_BUFFER, pbuf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
const FB = {};
function fbo(name, w, h) {
  let f = FB[name];
  if (!f || f.w !== w || f.h !== h) {
    const tex = (f && f.tex) || gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    for (const [k, v] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    const fb = (f && f.fb) || gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    f = FB[name] = { tex, fb, w, h };
  }
  return f;
}
function pass(dst, mode, texs, set) {
  gl.useProgram(pprog);
  gl.bindFramebuffer(gl.FRAMEBUFFER, dst ? dst.fb : null);
  gl.viewport(0, 0, dst ? dst.w : gl.canvas.width, dst ? dst.h : gl.canvas.height);
  texs.forEach((t, i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t.tex); gl.uniform1i(PU["t" + i], i); });
  gl.uniform1i(PU.mode, mode); if (set) set();
  gl.bindBuffer(gl.ARRAY_BUFFER, pbuf); gl.enableVertexAttribArray(pA); gl.vertexAttribPointer(pA, 2, gl.FLOAT, false, 8, 0);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  gl.activeTexture(gl.TEXTURE0);
}
function blur2(src, tmp, sigX, sigY) {   // sigma: 이 버퍼 픽셀 기준
  pass(tmp, 2, [src], () => gl.uniform2f(PU.dir, sigX / src.w, 0));
  pass(src, 2, [tmp], () => gl.uniform2f(PU.dir, 0, sigY / tmp.h));
}
function activeFilter() {
  const f = reel().filter || S.project.filter;
  return f && FILTERS.types[f.type] && S.before !== 2 ? f : null;
}
function applyFilter(scene, f) {
  const F = FILTERS.types[f.type], k = +f.strength || 0.25, W = scene.w, H = scene.h;
  const q = (n) => fbo(n, Math.max(2, Math.round(W / 4)), Math.max(2, Math.round(H / 4)));
  const hf = (n) => fbo(n, Math.max(2, Math.round(W / 2)), Math.max(2, Math.round(H / 2)));
  const B = q("qB"), Bt = q("qBt"), Fq = q("qF"), Ft = q("qFt"), Sh = hf("hS"), St = hf("hSt");
  pass(B, 0, [scene], () => gl.uniform1f(PU.thr, F.thr));
  const sb = F.sigma * (F.horizontal ? W : H) / 4;
  if (F.horizontal) blur2(B, Bt, sb, 0.01); else blur2(B, Bt, sb, sb);
  pass(Fq, 1, [scene]); const sf = (F.horizontal ? 0.02 : F.sigma) * H / 4; blur2(Fq, Ft, sf, sf);
  pass(Sh, 1, [scene]); const ss = Math.max(0.3, F.softSigma * H / 2); blur2(Sh, St, ss, ss);
  pass(null, 3, [scene, Sh, B, Fq], () => { gl.uniform1f(PU.bloom, F.bloom * k); gl.uniform1f(PU.lift, F.lift * k); gl.uniform1f(PU.soft, F.soft * k); gl.uniform3f(PU.tint, ...F.tint); });
}

/* ───────── 영상 요소 관리 ───────── */
const vids = new Map();   // key -> <video>
function videoFor(key, url) {
  let v = vids.get(key);
  if (!v) { v = document.createElement("video"); v.preload = "auto"; v.playsInline = true; v.muted = true; v.crossOrigin = "anonymous"; vids.set(key, v); }
  if (v._url !== url) { v._url = url; v.src = url; }
  return v;
}
const refAudio = new Audio(); refAudio.preload = "auto"; refAudio.crossOrigin = "anonymous";
/* 현장음+효과음을 완성본과 똑같이 섞은 소리(서버가 만들어 줌). 편집이 바뀌면 다시 만든다 */
const mixAudio = new Audio(); mixAudio.preload = "auto";
const MIX = { sig: null, url: null, busy: false };
function mixSig(r) { return JSON.stringify([r.id, r.dur, r.masterGain, r.shots.map(x => [x.src, x.in, x.t0, x.t1, x.speed, x.vol]), (r.sfx || []).map(e => [e.file, e.t0, e.in, e.dur, e.vol, e.fi, e.fo, e.hp, e.lp, e.lim, e.off])]); }
function mixReady(r) { return r.audio === "clips" && MIX.url && MIX.rid === r.id; }
async function ensureMix() {
  if (!S.project) return; const r = reel(); const el = $("#mixState");
  if (r.audio !== "clips") return;
  const sig = mixSig(r);
  if (MIX.sig === sig) { if (el) el.textContent = ""; return; }
  if (el) el.textContent = "소리 만드는 중…";
  if (MIX.busy || S.pending || S.saving) return;
  MIX.busy = true;
  try {
    const j = await (await fetch("/api/mix", { method: "POST", body: JSON.stringify({ id: r.id }) })).json();
    if (j.ok) { MIX.sig = sig; MIX.rid = r.id; if (MIX.url !== j.url) { MIX.url = j.url; const was = S.playing; mixAudio.src = j.url; if (was) { mixAudio.currentTime = S.t; } } }
    else if (el) el.textContent = "소리 만들기 실패";
  } catch (e) {}
  MIX.busy = false;
}
setInterval(ensureMix, 600);
const uidNew = () => Math.random().toString(16).slice(2, 10);
function sfxList(r) { const l = r.sfx || []; for (const e of l) if (!e.uid) e.uid = uidNew(); return l; }
let refVideo = null;
let actx = null, analyser = null, levelBuf = null;
function ensureAnalyser() {
  if (actx) return;
  try { actx = new AudioContext(); const src = actx.createMediaElementSource(refAudio); analyser = actx.createAnalyser(); analyser.fftSize = 512;
    src.connect(analyser); analyser.connect(actx.destination); levelBuf = new Uint8Array(analyser.fftSize); } catch (e) {}
}
function itemUrl(it) {
  const s = S.sources[it.src]; if (!s) return null;
  if (it.stab) { const k = S.stab[stabKey(it)]; if (k && k.ready) return k.url; }
  return "/media/" + s.proxy;
}
function itemOffset(it) { // 손떨방 미리보기 파일은 in 지점에서 시작
  if (it.stab) { const k = S.stab[stabKey(it)]; if (k && k.ready) return 0; }
  return +it.in;
}
function stabKey(it) { return `${it.src}|${(+it.in).toFixed(3)}|${segOf(it).toFixed(3)}|${it.stabSmooth || 20}`; }
function segOf(it) { return (it.t1 - it.t0) * (+it.speed || 1); }

function activeItems(r, t) {
  const out = [];
  for (const s of r.shots) out.push({ it: s, kind: "shot" });
  if (r.grid) for (const c of r.grid.items) out.push({ it: c, kind: "cell" });
  return out;
}
function syncMedia(t) {
  const r = reel(); const want = new Set();
  const useMix = mixReady(r);
  if (useMix) {
    mixAudio.volume = +$("#monVol").value;
    if (S.playing) { if (mixAudio.paused) { mixAudio.currentTime = t; mixAudio.play().catch(() => {}); } else if (Math.abs(mixAudio.currentTime - t) > 0.12) mixAudio.currentTime = t; }
    else if (!mixAudio.paused) mixAudio.pause();
  } else if (!mixAudio.paused) mixAudio.pause();
  for (const { it, kind } of activeItems(r, t)) {
    const active = t >= it.t0 && t < it.t1, soon = !active && it.t0 > t && it.t0 - t < 1.2;
    if (!active && !soon) continue;
    const url = itemUrl(it); if (!url) continue;
    const v = videoFor(it.uid, url); want.add(it.uid);
    const off = itemOffset(it); const sp = +it.speed || 1;
    const desired = off + Math.max(0, t - it.t0) * sp;
    if (v.playbackRate !== sp) v.playbackRate = sp;
    const isAudio = r.audio === "clips" && kind === "shot";
    v.muted = useMix || !(isAudio && active); v.volume = Math.min(1, (+it.vol || 1) * +$("#monVol").value);
    if (active) {
      if (S.playing) {
        if (v.paused) { v.currentTime = desired; v.play().catch(() => {}); }
        else if (Math.abs(v.currentTime - desired) > 0.25) v.currentTime = desired;
      } else {
        if (!v.paused) v.pause();
        if (Math.abs(v.currentTime - desired) > 0.02 && !v.seeking) v.currentTime = desired;
      }
    } else { if (!v.paused) v.pause(); if (Math.abs(v.currentTime - off) > 0.05 && !v.seeking) v.currentTime = off; }
  }
  for (const [k, v] of vids) if (!want.has(k) && !v.paused) v.pause();
  if (S.refMode) {
    if (!refVideo) { refVideo = document.createElement("video"); refVideo.muted = true; refVideo.preload = "auto"; refVideo.crossOrigin = "anonymous"; }
    const u = "/media/" + r.ref; if (refVideo._url !== u) { refVideo._url = u; refVideo.src = u; }
    if (S.playing) { if (refVideo.paused) { refVideo.currentTime = t; refVideo.play().catch(() => {}); } else if (Math.abs(refVideo.currentTime - t) > 0.2) refVideo.currentTime = t; }
    else { if (!refVideo.paused) refVideo.pause(); if (Math.abs(refVideo.currentTime - t) > 0.03 && !refVideo.seeking) refVideo.currentTime = t; }
  } else if (refVideo && !refVideo.paused) refVideo.pause();
}

/* ───────── 화면 그리기 ───────── */
let K = 0.5; // 미리보기 배율 (캔버스 px / 출력 px)
/* 화면 확대: S.vz (1 = 창에 맞춤). 확대하면 캔버스 해상도도 올려 또렷하게(원본 크기까지). 넘치는 부분은 스크롤·끌기로 이동 */
function setZoom(z, cx, cy) {
  const st = $("#stage"), sc = $("#screen");
  z = Math.min(8, Math.max(1, z));
  const b0 = sc.getBoundingClientRect(), sb = st.getBoundingClientRect();
  if (cx == null) { cx = sb.left + sb.width / 2; cy = sb.top + sb.height / 2; }
  const fx = (cx - b0.left) / b0.width, fy = (cy - b0.top) / b0.height;
  S.vz = z; fitScreen(); drawFrame();
  const b1 = sc.getBoundingClientRect();
  st.scrollLeft += (b1.left + fx * b1.width) - cx; st.scrollTop += (b1.top + fy * b1.height) - cy;
}
(function () {
  const st = $("#stage");
  st.addEventListener("wheel", e => { if (!(e.ctrlKey || e.altKey)) return; e.preventDefault(); setZoom((S.vz || 1) * (e.deltaY < 0 ? 1.15 : 1 / 1.15), e.clientX, e.clientY); }, { passive: false });
  let pan = null;
  st.addEventListener("pointerdown", e => {
    const onEmpty = e.target === st || e.target.classList.contains("halo");
    if ((S.vz || 1) > 1.001 && (e.button === 1 || e.altKey || onEmpty)) { e.preventDefault(); pan = [e.clientX, e.clientY, st.scrollLeft, st.scrollTop]; st.setPointerCapture(e.pointerId); st.classList.add("panning"); }
  }, true);
  st.addEventListener("pointermove", e => { if (!pan) return; st.scrollLeft = pan[2] - (e.clientX - pan[0]); st.scrollTop = pan[3] - (e.clientY - pan[1]); });
  st.addEventListener("pointerup", () => { pan = null; st.classList.remove("panning"); });
})();
function fitScreen() {
  const r = reel(); const st = $("#stage");
  const aw = st.clientWidth - 60, ah = st.clientHeight - 60;
  const sc = Math.min(aw / r.w, ah / r.h) * (S.vz || 1);
  const cw = Math.round(r.w * sc), ch = Math.round(r.h * sc);
  K = Math.min(1, Math.max(0.3, sc * (window.devicePixelRatio || 1)));
  st.classList.toggle("zoomed", (S.vz || 1) > 1.001);
  const zl = $("#zFit"); if (zl) zl.textContent = (S.vz || 1) > 1.001 ? Math.round(S.vz * 100) + "%" : "맞춤";
  for (const c of [$("#gl"), $("#ov")]) { c.width = Math.round(r.w * K); c.height = Math.round(r.h * K); c.style.width = cw + "px"; c.style.height = ch + "px"; }
  gl.viewport(0, 0, $("#gl").width, $("#gl").height);
  st.style.setProperty("--hw", cw + 40 + "px"); st.style.setProperty("--hh", ch + 40 + "px");
  placeWipe();
}
function drawFrame() {
  const r = reel(), t = S.t, W = gl.canvas.width, H = gl.canvas.height;
  const flt = activeFilter(), scene = flt ? fbo("scene", W, H) : null;
  gl.bindFramebuffer(gl.FRAMEBUFFER, scene ? scene.fb : null); gl.viewport(0, 0, W, H);
  gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT);
  const cl = cells(r);
  for (const { it, kind } of activeItems(r, t)) {
    if (!(t >= it.t0 && t < it.t1)) continue;
    const s = S.sources[it.src]; if (!s) continue;
    let dest, dw, dh;
    if (kind === "cell") { const c = cl[it.cell]; dest = [c[0] * K, c[1] * K, c[2] * K, c[3] * K]; dw = c[2]; dh = c[3]; }
    else { dest = [0, 0, W, H]; dw = r.w; dh = r.h; }
    const [x0, y0, cw, ch] = cropRect(s.w, s.h, dw, dh, it.x ?? .5, it.y ?? .5, it.zoom || 1);
    const uv = [x0 / s.w, y0 / s.h, (x0 + cw) / s.w, (y0 + ch) / s.h];
    if (S.before === 2) drawVideo(vids.get(it.uid), it.uid, dest, uv, null, true);
    else {
      drawVideo(vids.get(it.uid), it.uid, dest, uv, lookFor(it));
      if (S.before === 1 && dest[0] < W / 2) drawVideo(vids.get(it.uid), it.uid, dest, uv, null, true, [dest[0], dest[1], Math.min(dest[2], W / 2 - dest[0]), dest[3]]);
    }
  }
  if (scene) { applyFilter(scene, flt); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, W, H); }
  if (S.refMode && refVideo && refVideo.videoWidth) {
    const sx = Math.round(W * S.wipe);
    const rw = refVideo.videoWidth, rh = refVideo.videoHeight;
    const sc = Math.min(W / rw, H / rh), dw = rw * sc, dh = rh * sc;
    gl.enable(gl.SCISSOR_TEST); gl.scissor(sx, 0, W - sx, H); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT); gl.disable(gl.SCISSOR_TEST);
    drawVideo(refVideo, "__ref", [(W - dw) / 2, (H - dh) / 2, dw, dh], [0, 0, 1, 1], null, true, [sx, 0, W - sx, H]);
  }
  drawOverlay();
}
function drawLine(ctx, line, cx, y, size, track) {   // render.py draw_line 과 같은 방식
  if (!track) { ctx.fillText(line, cx, y); return; }
  const tr = track * size, al = ctx.textAlign; ctx.textAlign = "left";
  const w = ctx.measureText(line).width + tr * (line.length - 1); const x0 = cx - w / 2;
  for (let i = 0; i < line.length; i++) ctx.fillText(line[i], x0 + ctx.measureText(line.slice(0, i)).width + tr * i, y);
  ctx.textAlign = al;
}
const roughCache = new Map();
function drawRough(ctx, tx, L) {   // render.py roughen 과 같은 공식(흐림 → 좌표 해시 잡음 → 0.5 에서 자르기)
  const W = ctx.canvas.width, H = ctx.canvas.height;
  const key = JSON.stringify([tx.text, tx.font, tx.size, tx.x, tx.y, tx.color, tx.lineH, tx.track, tx.rough, W, H]);
  let c = roughCache.get(key);
  if (!c) {
    c = document.createElement("canvas"); c.width = W; c.height = H; const x = c.getContext("2d");
    x.font = ctx.font; x.textAlign = "center"; x.textBaseline = "alphabetic"; x.fillStyle = "#fff";
    const r = Math.max(0.6, L.size * 0.012 * tx.rough); x.filter = `blur(${r}px)`;
    L.lines.forEach((l, i) => drawLine(x, l, L.x, L.y + i * L.lh, L.size, tx.track || 0));
    const im = x.getImageData(0, 0, W, H), d = im.data, k = 1 / Math.max(1, L.size * 0.01);
    const col = tx.color || "#ffffff", cr = parseInt(col.slice(1, 3), 16), cg = parseInt(col.slice(3, 5), 16), cb = parseInt(col.slice(5, 7), 16);
    for (let yy = 0; yy < H; yy++) for (let xx = 0; xx < W; xx++) {
      const o = (yy * W + xx) * 4; const b = d[o + 3] / 255; if (b === 0) continue;
      const sn = Math.sin(Math.floor(xx * k) * 12.9898 + Math.floor(yy * k) * 78.233) * 43758.5453; const n = Math.abs(sn - Math.trunc(sn)) - 0.5;
      const on = b + n * 0.3 * tx.rough > 0.5; d[o] = cr; d[o + 1] = cg; d[o + 2] = cb; d[o + 3] = on ? 255 : 0;
    }
    x.filter = "none"; x.putImageData(im, 0, 0);
    if (roughCache.size > 40) roughCache.clear(); roughCache.set(key, c);
  }
  ctx.drawImage(c, 0, 0);
}
const imgCache = new Map();
function imgFor(src) { let im = imgCache.get(src); if (!im) { im = new Image(); im.src = "/media/" + src; imgCache.set(src, im); } return im; }
function textLayout(tx, ctx) {
  if (tx.image) {
    const im = imgFor(tx.image), h = tx.size * K, w = im.naturalWidth ? h * im.naturalWidth / im.naturalHeight : h * 1.6;
    const x = tx.x * reel().w * K, y = tx.y * reel().h * K;
    return { size: h, lh: 0, lines: [], x, y, w, box: [x - w / 2, y - h / 2, w, h] };
  }
  const size = tx.size * K, lh = size * (tx.lineH ?? 1.18);
  ctx.font = `${size}px "${fontFamily(tx.font)}"`;
  const lines = tx.text.split("\n");
  const x = tx.x * reel().w * K, y = tx.y * reel().h * K;
  let w = 0; for (const l of lines) w = Math.max(w, ctx.measureText(l).width);
  return { size, lh, lines, x, y, box: [x - w / 2 - 6, y - size * 0.9, w + 12, lh * (lines.length - 1) + size * 1.15] };
}
function drawOverlay() {
  const r = reel(), ov = $("#ov"), ctx = ov.getContext("2d"), t = S.t, W = ov.width, H = ov.height;
  ctx.clearRect(0, 0, W, H);
  if (r.grid) {
    const g = r.grid, lw = (g.line || 6) * K; ctx.fillStyle = g.lineColor || "#0b0b0b";
    for (const c of g.cols.slice(1, -1)) ctx.fillRect(Math.round(c * r.w) * K - lw / 2, 0, lw, H);
    for (const v of g.rows.slice(1, -1)) ctx.fillRect(0, Math.round(v * r.h) * K - lw / 2, W, lw);
  }
  const wipeX = S.refMode ? W * S.wipe : W;
  ctx.save(); ctx.beginPath(); ctx.rect(0, 0, wipeX, H); ctx.clip();
  for (const tx of r.texts || []) {
    if (!(t >= tx.t0 && t < tx.t1)) continue;
    const L = textLayout(tx, ctx);
    let a = 1; const f = +tx.fade || 0;
    if (f > 0) a = Math.min(1, (t - tx.t0) / f, (tx.t1 - t) / f);
    ctx.globalAlpha = Math.max(0, a);
    ctx.textAlign = "center"; ctx.textBaseline = "alphabetic";
    ctx.shadowColor = `rgba(0,0,0,${Math.min(1, tx.shadow || 0)})`; ctx.shadowBlur = (tx.shadow ? L.size * 0.15 : 0); ctx.shadowOffsetY = tx.shadow ? L.size * 0.05 : 0;
    ctx.fillStyle = tx.color || "#fff";
    if (tx.image) { const im = imgFor(tx.image); if (im.complete && im.naturalWidth) ctx.drawImage(im, ...L.box); }
    else if (tx.rough) { ctx.shadowColor = "transparent"; drawRough(ctx, tx, L); }
    else L.lines.forEach((l, i) => drawLine(ctx, l, L.x, L.y + i * L.lh, L.size, tx.track || 0));
    ctx.shadowColor = "transparent"; ctx.globalAlpha = 1;
    if (S.sel && S.sel.uid === tx.uid) { ctx.strokeStyle = "#f3c77a"; ctx.setLineDash([6, 4]); ctx.lineWidth = 1.5; ctx.strokeRect(...L.box); ctx.setLineDash([]); }
  }
  ctx.restore();
  if (S.sel && S.sel.kind === "cell") {
    const it = findItem(S.sel.uid); if (it && t >= it.t0 && t < it.t1) { const c = cells(r)[it.cell]; ctx.strokeStyle = "#ff6a3d"; ctx.lineWidth = 3; ctx.strokeRect(c[0] * K + 1.5, c[1] * K + 1.5, c[2] * K - 3, c[3] * K - 3); }
  }
  if (S.before) {
    const tag = (txt, x, al) => { ctx.font = `700 ${Math.max(11, 13 * K * 2)}px Neo`; ctx.textAlign = al; ctx.textBaseline = "top"; const w = ctx.measureText(txt).width; ctx.fillStyle = "rgba(18,10,7,.8)"; ctx.fillRect(al === "left" ? x - 6 : x - w - 6, 8, w + 12, 26 * K * 1.6); ctx.fillStyle = "#f3c77a"; ctx.fillText(txt, x, 13); };
    if (S.before === 1) { ctx.strokeStyle = "#f3c77a"; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(W / 2, 0); ctx.lineTo(W / 2, H); ctx.stroke(); tag("보정 전", 14, "left"); tag("보정 후", W - 14, "right"); }
    else tag("소니 LUT만", 14, "left");
  }
  if (S.safe) {
    ctx.fillStyle = "rgba(255,106,61,.16)";
    if (r.h > r.w) { ctx.fillRect(0, 0, W, H * 0.11); ctx.fillRect(0, H * 0.8, W, H * 0.2); ctx.fillRect(W * 0.86, H * 0.45, W * 0.14, H * 0.35); }
    else { ctx.strokeStyle = "rgba(243,199,122,.6)"; ctx.setLineDash([5, 5]); ctx.strokeRect(W * 0.05, H * 0.05, W * 0.9, H * 0.9); ctx.setLineDash([]); }
    ctx.strokeStyle = "rgba(243,199,122,.35)"; ctx.beginPath(); ctx.moveTo(W / 2, 0); ctx.lineTo(W / 2, H); ctx.moveTo(0, H / 2); ctx.lineTo(W, H / 2); ctx.stroke();
  }
}
let scopeT = 0;
function drawScope() {
  const now = performance.now(); if (now - scopeT < 250) return; scopeT = now;
  const w = 64, h = 36, c = gl.canvas; const px = new Uint8Array(w * h * 4);
  // 축소 샘플: 캔버스 전체를 균등 간격으로 읽는다
  const tmp = new Uint8Array(4); const hist = [new Uint32Array(64), new Uint32Array(64), new Uint32Array(64)];
  const big = new Uint8Array(c.width * c.height * 4); gl.readPixels(0, 0, c.width, c.height, gl.RGBA, gl.UNSIGNED_BYTE, big);
  const step = Math.max(1, Math.floor(c.width * c.height / 6000));
  for (let i = 0; i < c.width * c.height; i += step) { const o = i * 4; hist[0][big[o] >> 2]++; hist[1][big[o + 1] >> 2]++; hist[2][big[o + 2] >> 2]++; }
  const sc = $("#scope"), x = sc.getContext("2d"); sc.width = sc.clientWidth * 2; sc.height = 180; x.clearRect(0, 0, sc.width, sc.height);
  const mx = Math.max(...hist.map(hh => Math.max(...hh))) || 1;
  x.globalCompositeOperation = "lighter";
  ["rgba(255,80,60,.75)", "rgba(90,230,120,.6)", "rgba(80,140,255,.7)"].forEach((col, k) => {
    x.fillStyle = col; x.beginPath(); x.moveTo(0, sc.height);
    for (let i = 0; i < 64; i++) x.lineTo(i / 63 * sc.width, sc.height - Math.sqrt(hist[k][i] / mx) * sc.height * 0.95);
    x.lineTo(sc.width, sc.height); x.fill();
  });
  x.globalCompositeOperation = "source-over";
  let sum = 0, n = 0; for (let i = 0; i < 64; i++) { const tot = hist[0][i] + hist[1][i] + hist[2][i]; sum += tot * i; n += tot; }
  $("#scopeInfo").textContent = `평균 밝기 ${Math.round(sum / n / 63 * 100)}%`;
}

/* ───────── 재생 루프 ───────── */
let clock0 = 0, t0play = 0;
function play() {
  const r = reel(); if (S.t >= r.dur - 0.02) S.t = 0;
  S.playing = true; clock0 = performance.now(); t0play = S.t;
  if (r.audio === "ref") { ensureAnalyser(); actx && actx.resume(); refAudio.currentTime = S.t; refAudio.volume = +$("#monVol").value; refAudio.play().catch(() => {}); }
  $("#btnPlay").textContent = "❚❚";
}
function pause() { S.playing = false; refAudio.pause(); mixAudio.pause(); for (const v of vids.values()) v.pause(); if (refVideo) refVideo.pause(); $("#btnPlay").textContent = "▶"; }
function seek(t) { const r = reel(); S.t = Math.max(0, Math.min(r.dur - 1 / FPS / 2, t)); if (S.playing) { clock0 = performance.now(); t0play = S.t; refAudio.currentTime = S.t; } }
function tick() {
  const r = reel();
  if (S.playing) {
    if (r.audio === "ref" && !refAudio.paused && refAudio.readyState >= 2) S.t = refAudio.currentTime;
    else S.t = t0play + (performance.now() - clock0) / 1000;
    if (S.t >= r.dur) { if (S.loop) { seek(0); if (r.audio === "ref") refAudio.currentTime = 0; } else { S.t = r.dur - 0.001; pause(); } }
  }
  syncMedia(S.t); drawFrame(); updateClock(); placePlayhead(); drawScope(); monTick();
  if (analyser && S.playing && r.audio === "ref") { analyser.getByteTimeDomainData(levelBuf); let m = 0; for (const v of levelBuf) m = Math.max(m, Math.abs(v - 128)); document.documentElement.style.setProperty("--glow", (0.45 + m / 128 * 0.9).toFixed(2)); }
  else document.documentElement.style.setProperty("--glow", "0.55");
  requestAnimationFrame(tick);
}
function fmt(t) { const m = Math.floor(t / 60), s = t - m * 60; return `${String(m).padStart(2, "0")}:${s.toFixed(2).padStart(5, "0")}`; }
function updateClock() { $("#tcNow").textContent = fmt(S.t); $("#tcDur").textContent = fmt(reel().dur); }

/* ───────── 화면에서 끌기 (자막 위치 · 화면 위치) ───────── */
function findItem(uid) {
  const r = reel();
  return r.shots.find(s => s.uid === uid) || (r.grid && r.grid.items.find(s => s.uid === uid)) || (r.texts || []).find(s => s.uid === uid) || (r.sfx || []).find(s => s.uid === uid);
}
function hitTest(px, py) {
  const r = reel(), ctx = $("#ov").getContext("2d"), t = S.t;
  for (const tx of [...(r.texts || [])].reverse()) {
    if (!(t >= tx.t0 && t < tx.t1)) continue; const b = textLayout(tx, ctx).box;
    if (px >= b[0] && px <= b[0] + b[2] && py >= b[1] && py <= b[1] + b[3]) return { kind: "text", uid: tx.uid };
  }
  if (r.grid) { const cl = cells(r); for (const it of r.grid.items) { if (!(t >= it.t0 && t < it.t1)) continue; const c = cl[it.cell]; if (px >= c[0] * K && px < (c[0] + c[2]) * K && py >= c[1] * K && py < (c[1] + c[3]) * K) return { kind: "cell", uid: it.uid }; } }
  const s = r.shots.find(s => t >= s.t0 && t < s.t1); return s ? { kind: "shot", uid: s.uid } : null;
}
(function setupDrag() {
  const ov = $("#ov"); let drag = null;
  const pos = e => { const b = ov.getBoundingClientRect(); return [(e.clientX - b.left) / b.width * ov.width, (e.clientY - b.top) / b.height * ov.height]; };
  ov.addEventListener("pointerdown", e => {
    const [px, py] = pos(e); const h = hitTest(px, py); if (!h) return;
    select(h.kind, h.uid, true);
    const it = findItem(h.uid); S.undo.push(snapshot()); S.redo = [];
    drag = { h, it, px, py, x: it.x, y: it.y }; ov.setPointerCapture(e.pointerId);
  });
  ov.addEventListener("pointermove", e => {
    if (!drag) return; const [px, py] = pos(e); const r = reel(); const it = drag.it;
    if (drag.h.kind === "text") {
      let nx = drag.x + (px - drag.px) / (r.w * K), ny = drag.y + (py - drag.py) / (r.h * K);
      if (Math.abs(nx - 0.5) < 0.008) nx = 0.5; // 가운데 자석
      it.x = +nx.toFixed(4); it.y = +ny.toFixed(4);
    } else {
      const s = S.sources[it.src]; let dw = r.w, dh = r.h;
      if (drag.h.kind === "cell") { const c = cells(r)[it.cell]; dw = c[2]; dh = c[3]; }
      const [, , cw, ch] = cropRect(s.w, s.h, dw, dh, it.x, it.y, it.zoom || 1);
      const scaleX = cw / (dw * K), scaleY = ch / (dh * K);
      it.x = +Math.min(1, Math.max(0, drag.x - (px - drag.px) * scaleX / s.w)).toFixed(4);
      it.y = +Math.min(1, Math.max(0, drag.y - (py - drag.py) * scaleY / s.h)).toFixed(4);
    }
    scheduleSave(); renderInspector(true);
  });
  ov.addEventListener("pointerup", () => { drag = null; });
  ov.addEventListener("wheel", e => {
    if (e.ctrlKey || e.altKey) return;   // Ctrl/Alt+휠은 화면 확대(아래 setZoom)
    const [px, py] = pos(e); const h = hitTest(px, py); if (!h) return; e.preventDefault();
    const it = findItem(h.uid); select(h.kind, h.uid, true);
    if (h.kind === "text") { mutate(() => { it.size = Math.max(8, Math.round(it.size * (e.deltaY < 0 ? 1.04 : 0.96))); }, { quiet: true }); }
    else mutate(() => { it.zoom = +Math.min(4, Math.max(1, (it.zoom || 1) * (e.deltaY < 0 ? 1.04 : 0.96))).toFixed(3); }, { quiet: true });
    renderInspector(true);
  }, { passive: false });
})();

/* 레퍼런스 비교 손잡이 */
function placeWipe() { const h = $("#wipeHandle"); h.hidden = !S.refMode; h.style.left = (S.wipe * 100) + "%"; }
(function () {
  const h = $("#wipeHandle"); let d = false;
  h.addEventListener("pointerdown", e => { d = true; h.setPointerCapture(e.pointerId); });
  h.addEventListener("pointermove", e => { if (!d) return; const b = $("#screen").getBoundingClientRect(); S.wipe = Math.min(1, Math.max(0, (e.clientX - b.left) / b.width)); placeWipe(); });
  h.addEventListener("pointerup", () => d = false);
})();

/* ───────── 머리줄 · 릴스 탭 ───────── */
function renderTabs() {
  const el = $("#reelTabs"); el.innerHTML = "";
  S.project.reels.forEach((r, i) => {
    const st = S.renderState[r.id] || {}; const b = document.createElement("button");
    b.className = "reel-tab" + (i === S.ri ? " on" : ""); b.style.setProperty("--c", REEL_COLORS[i % 5]);
    const cls = st.state === "완료" ? "done" : (st.state === "렌더링" || st.state === "준비" || st.state === "대기") ? "run" : "";
    b.innerHTML = `<i class="ratio ${r.w > r.h ? "h" : "v"}"></i><div><b>${esc(r.name)}</b><small>${r.w > r.h ? "가로 16:9" : "세로 9:16"} · ${r.dur.toFixed(1)}초 · ${r.audio === "ref" ? "레퍼런스 소리" : "현장음"}</small>${cls === "run" ? `<small class="tabeta">${etaText(r.id)}</small>` : ""}</div><i class="state ${cls}" title="${esc(st.state || "아직 렌더 안 함")}"></i>`;
    b.onclick = () => switchReel(i); el.appendChild(b);
  });
}
function switchReel(i) {
  pause(); S.ri = i; S.t = 0; S.sel = null;
  for (const v of vids.values()) { v.pause(); v.removeAttribute("src"); v.load(); } vids.clear();
  for (const t of texCache.values()) gl.deleteTexture(t); texCache.clear();
  refAudio.src = "/media/" + reel().ref;
  const first = reel().shots[0]; if (first) S.sel = { kind: "shot", uid: first.uid };
  refreshAll(); fitScreen();
}
function esc(s) { return String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])); }

/* ───────── 촬영본 패널 ───────── */
function makeClip(id, s, used, cur, onPick) {
  const d = document.createElement("div"); d.className = `clip ${s.orient}` + (used.has(id) ? " used" : "") + (cur && cur.src === id ? " cur" : "") + (S.mon.id === id ? " mon" : "");
  d.draggable = true; d.title = `${id} · ${s.orient === "h" ? "가로" : "세로"} · ${s.dur.toFixed(1)}초`;
  const lab = `<div class="lab"><span>${id}</span><span class="o">${s.orient === "h" ? "가로" : "세로"} ${s.dur.toFixed(0)}s</span></div>`;
  if (s.hasStrip) {
    d.innerHTML = `<i class="strip" style="background-image:url(/media/${s.strip});background-position:${(8 / 19) * 100}% 0"></i>${lab}`;
    const st = $(".strip", d);
    d.onmousemove = e => { const b = d.getBoundingClientRect(); const f = Math.min(19, Math.max(0, Math.floor((e.clientX - b.left) / b.width * 20))); st.style.backgroundPosition = `${f / 19 * 100}% 0`; d._hover = f / 20 * s.dur; };
    d.onmouseleave = () => { st.style.backgroundPosition = `${(8 / 19) * 100}% 0`; d._hover = null; };
  } else d.innerHTML = `<img loading="lazy" src="/media/${s.thumb}" alt="">${lab}`;
  d.onclick = () => { loadMon(id, d._hover != null ? d._hover : null); onPick && onPick(); };
  d.ondblclick = () => { assignSource(id, null, d._hover != null ? d._hover : null); onPick && onPick(); };
  d.ondragstart = e => e.dataTransfer.setData("text/src", id);
  return d;
}
function binContext() {
  const r = reel();
  const used = new Set([...r.shots.map(s => s.src), ...(r.grid ? r.grid.items.map(s => s.src) : [])]);
  const cur = S.sel && (S.sel.kind === "shot" || S.sel.kind === "cell") ? findItem(S.sel.uid) : null;
  return [used, cur];
}
function renderBin() {
  const g = $("#binGrid"); g.innerHTML = ""; g.classList.toggle("c1", (S.binCols || 1) === 1);
  const [used, cur] = binContext();
  for (const [id, s] of Object.entries(S.sources)) {
    if (S.binFilter !== "all" && s.orient !== S.binFilter) continue;
    g.appendChild(makeClip(id, s, used, cur));
  }
}
function openBrowser() {
  const g = $("#brGrid"); g.innerHTML = ""; const [used, cur] = binContext(); const f = S.brFilter || "all";
  for (const [id, s] of Object.entries(S.sources)) { if (f !== "all" && s.orient !== f) continue; g.appendChild(makeClip(id, s, used, cur, closeBrowser)); }
  $("#browser").hidden = false;
}
function closeBrowser() { $("#browser").hidden = true; }
function assignSource(id, uid, inPt) {
  const target = uid ? findItem(uid) : (S.sel && (S.sel.kind === "shot" || S.sel.kind === "cell") ? findItem(S.sel.uid) : null);
  if (!target) { toast("먼저 타임라인에서 바꿀 컷을 고르세요"); return; }
  const s = S.sources[id]; const seg = segOf(target);
  const keepPos = target.src === id;
  mutate(() => { target.src = id; target.in = +Math.max(0, Math.min(inPt != null ? inPt : +target.in, s.dur - seg - 0.05)).toFixed(3); if (!keepPos) { target.x = 0.5; target.y = 0.5; target.zoom = 1; } });
  seek(target.t0 + 0.001);
  toast(`${id} 로 바꿨어요`);
}

/* ───────── 소스 모니터 ───────── */
const monV = $("#monVideo");
function loadMon(id, t) {
  const s = S.sources[id]; if (!s) return;
  const sameSrc = S.mon.id === id;
  S.mon.id = id; if (!sameSrc) S.mon.mark = null;
  const url = "/media/" + s.proxy; if (monV._url !== url) { monV._url = url; monV.src = url; }
  const go = () => { if (t != null) monV.currentTime = t; };
  if (monV.readyState >= 1) go(); else monV.addEventListener("loadedmetadata", go, { once: true });
  $("#monEmpty").style.display = "none"; $("#monScreen").style.aspectRatio = s.orient === "h" ? "16/9" : "16/12";
  renderBinMarks();
}
function renderBinMarks() { $$("#binGrid .clip").forEach(c => c.classList.toggle("mon", c.title.startsWith(S.mon.id + " "))); }
function monTick() {
  const s = S.sources[S.mon.id]; if (!s) return;
  const bar = $("#monBar"), t = monV.currentTime || 0;
  $(".head", bar).style.left = (t / s.dur * 100) + "%";
  const mk = $(".mark", bar); mk.style.display = S.mon.mark != null ? "block" : "none"; if (S.mon.mark != null) mk.style.left = (S.mon.mark / s.dur * 100) + "%";
  const it = S.sel && S.sel.kind !== "text" ? findItem(S.sel.uid) : null; const u = $(".used", bar);
  if (it) { const from = S.mon.mark != null ? S.mon.mark : t; u.style.display = "block"; u.style.left = (from / s.dur * 100) + "%"; u.style.width = (segOf(it) / s.dur * 100) + "%"; } else u.style.display = "none";
  $("#monTc").textContent = `${S.mon.id} · ${fmt(t)}${S.mon.mark != null ? "  시작 " + fmt(S.mon.mark) : ""}`;
  $("#monPlay").textContent = monV.paused ? "▶" : "❚❚";
}
function monMark() { if (!S.mon.id) return toast("먼저 촬영본을 클릭하세요"); S.mon.mark = +monV.currentTime.toFixed(3); toast(`시작 지점 ${fmt(S.mon.mark)}`); }
function monPut() { if (!S.mon.id) return toast("먼저 촬영본을 클릭하세요"); assignSource(S.mon.id, null, S.mon.mark != null ? S.mon.mark : +monV.currentTime.toFixed(3)); }
(function () {
  const bar = $("#monBar"); let d = false;
  const set = e => { const s = S.sources[S.mon.id]; if (!s) return; const b = bar.getBoundingClientRect(); monV.currentTime = Math.max(0, Math.min(s.dur, (e.clientX - b.left) / b.width * s.dur)); };
  bar.onpointerdown = e => { d = true; bar.setPointerCapture(e.pointerId); set(e); }; bar.onpointermove = e => d && set(e); bar.onpointerup = () => d = false;
  $("#monPlay").onclick = () => { if (!S.mon.id) return; if (monV.paused) { monV.muted = false; monV.volume = +$("#monVol").value; monV.play(); } else monV.pause(); };
  $("#monMark").onclick = monMark; $("#monPut").onclick = monPut;
})();

/* ───────── 컷 나누기 · 지우기 · 서로 바꾸기 · 달라붙기 ───────── */
function listOf(it) { const r = reel(); return r.shots.includes(it) ? r.shots : (r.grid && r.grid.items.includes(it)) ? r.grid.items : null; }
function splitSel() {
  const it = S.sel && S.sel.kind !== "text" ? findItem(S.sel.uid) : null; if (!it) return;
  const t = Math.round(S.t * FPS) / FPS;
  if (!(t > it.t0 + 0.1 && t < it.t1 - 0.1)) return toast("나눌 컷 안으로 재생 위치를 옮기세요");
  const arr = listOf(it); const sp = +it.speed || 1;
  const n = JSON.parse(JSON.stringify(it)); n.uid = Math.random().toString(16).slice(2, 10); n.t0 = +t.toFixed(3); n.in = +(+it.in + (t - it.t0) * sp).toFixed(3);
  mutate(() => { it.t1 = n.t0; arr.splice(arr.indexOf(it) + 1, 0, n); });
  select(S.sel.kind, n.uid, true); toast("컷을 나눴어요");
}
function deleteSel() {
  const it = S.sel && S.sel.kind !== "text" ? findItem(S.sel.uid) : null; if (!it) return;
  const r = reel(), arr = listOf(it), i = arr.indexOf(it);
  if (arr === r.shots) {
    if (arr.length < 2) return toast("마지막 남은 컷은 지울 수 없어요");
    mutate(() => { if (i > 0) arr[i - 1].t1 = it.t1; else { const nx = arr[1]; nx.in = +Math.max(0, +nx.in - (it.t1 - it.t0) * (+nx.speed || 1)).toFixed(3); nx.t0 = it.t0; } arr.splice(i, 1); });
    const keep = arr[Math.max(0, i - 1)]; select("shot", keep.uid, true);
  } else { mutate(() => arr.splice(i, 1)); S.sel = null; renderInspector(); }
  toast("컷을 지웠어요");
}
const SWAP_KEYS = ["src", "in", "x", "y", "zoom", "color", "stab", "stabSmooth", "vol", "speed"];
function swapItems(a, b) {
  mutate(() => {
    for (const k of SWAP_KEYS) { const t = a[k]; a[k] = b[k]; b[k] = t; if (a[k] === undefined) delete a[k]; if (b[k] === undefined) delete b[k]; }
    for (const x of [a, b]) { const s = S.sources[x.src]; x.in = +Math.max(0, Math.min(+x.in, s.dur - segOf(x) - 0.05)).toFixed(3); }
  });
  toast("두 컷의 영상을 바꿨어요");
}
function snapT(v, selfUid) {
  if (!S.snap) return v;
  const r = reel(), b = S.beats[r.id] || {}, th = 8 / S.pps;
  const c = [...(b.beats || []), ...(b.onsets || []), ...(r.refCuts || []), S.t, 0, r.dur];
  for (const x of [...r.shots, ...(r.grid ? r.grid.items : []), ...(r.texts || [])]) if (x.uid !== selfUid) c.push(x.t0, x.t1);
  let best = v, bd = th; for (const x of c) { const dd = Math.abs(x - v); if (dd < bd) { bd = dd; best = x; } }
  return best;
}
function swapDrag(e, it, kind) {
  const x0 = e.clientX, y0 = e.clientY; let on = false, target = null;
  const mv = ev => {
    if (!on && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 6) return; on = true;
    $$(".blk.swap").forEach(x => x.classList.remove("swap"));
    const el = document.elementFromPoint(ev.clientX, ev.clientY); const blk = el && el.closest(".blk");
    target = blk && blk.dataset.kind === kind && blk.dataset.uid !== it.uid ? findItem(blk.dataset.uid) : null;
    if (target) blk.classList.add("swap");
    document.body.style.cursor = "grabbing";
  };
  const up = () => { removeEventListener("pointermove", mv); removeEventListener("pointerup", up); document.body.style.cursor = ""; $$(".blk.swap").forEach(x => x.classList.remove("swap")); if (on && target) swapItems(it, target); };
  addEventListener("pointermove", mv); addEventListener("pointerup", up);
}

/* ───────── 인스펙터 ───────── */
function select(kind, uid, keepTab) {
  S.sel = { kind, uid };
  if (!keepTab) S.tab = kind === "text" ? "text" : (S.tab === "color" ? "color" : "shot");
  else if (kind === "text" && S.tab === "shot") S.tab = "text";
  else if (kind !== "text" && S.tab === "text") S.tab = "shot";
  $$("#inspTabs button").forEach(b => b.classList.toggle("on", b.dataset.tab === S.tab));
  renderInspector(); renderTimeline(); renderBin();
  if (kind !== "text" && kind !== "sfx" && kind !== "sfxadd") { const it = findItem(uid); if (it && monV.paused) { loadMon(it.src, +it.in); S.mon.mark = +it.in; } }
}
function slider(label, key, obj, min, max, step, cls = "", onCh) {
  const v = obj[key] ?? 0;
  return `<div class="row"><label>${label}</label><input type="range" class="${cls}" data-k="${key}" min="${min}" max="${max}" step="${step}" value="${v}"><input type="number" data-k="${key}" step="${step}" value="${(+v).toFixed(step < 0.01 ? 3 : 2)}"></div>`;
}
function bindInputs(root, obj, after) {
  $$("input[data-k], select[data-k], textarea[data-k]", root).forEach(inp => {
    let started = false;
    const apply = () => {
      if (!started) { S.undo.push(snapshot()); S.redo = []; started = true; }
      const k = inp.dataset.k; let v = inp.type === "range" || inp.type === "number" ? +inp.value : inp.value;
      if (inp.type === "checkbox") v = inp.checked;
      obj[k] = v;
      $$(`[data-k="${k}"]`, root).forEach(o => { if (o !== inp && o.type !== "checkbox") o.value = (typeof v === "number" && o.type === "number") ? v.toFixed(o.step && +o.step < 0.01 ? 3 : 2) : v; });
      scheduleSave(); after && after(k, v);
    };
    inp.addEventListener("input", apply);
    inp.addEventListener("change", () => { started = false; renderTimeline(); });
  });
}
function renderInspector(light) {
  if (light && document.activeElement && $("#inspBody").contains(document.activeElement)) return;
  const b = $("#inspBody"); const r = reel();
  if (S.tab === "shot") return inspShot(b, r);
  if (S.tab === "color") return inspColor(b, r);
  if (S.tab === "text") return inspText(b, r);
  return inspReel(b, r);
}
function inspShot(b, r) {
  if (S.sel && S.sel.kind === "sfx") return inspSfx(b, r);
  if (S.sel && S.sel.kind === "sfxadd") return inspSfxAdd(b, r);
  const it = S.sel && S.sel.kind !== "text" ? findItem(S.sel.uid) : null;
  if (!it) { b.innerHTML = `<p class="empty">타임라인이나 화면에서 컷을 고르면 쓸 구간, 화면 위치, 손떨방을 바꿀 수 있어요.</p>`; return; }
  const s = S.sources[it.src]; const d = it.t1 - it.t0; const sp = +it.speed || 1; const seg = d * sp; const maxIn = Math.max(0, s.dur - seg - 0.05);
  const st = S.stab[stabKey(it)];
  b.innerHTML = `
  <div class="srcbox"><img src="/media/${s.thumb}" alt=""><div><b>${it.src}</b><span>${s.orient === "h" ? "가로" : "세로"} 촬영본 · 전체 ${s.dur.toFixed(1)}초</span><br><span>${S.sel.kind === "cell" ? "그리드 칸 " + it.cell + " · " : ""}${fmt(it.t0)} → ${fmt(it.t1)} (${d.toFixed(2)}초${sp !== 1 ? ` · 속도 ${Math.round(sp * 100)}%` : ""})</span></div></div>
  <div class="sec"><h3>쓸 구간 <small>막대를 끌거나 [ ] 키로 1프레임씩</small></h3>
    <div class="inbar" id="inbar"><div class="seg-used" style="left:${it.in / s.dur * 100}%;width:${seg / s.dur * 100}%"></div></div>
    ${slider("시작 지점", "in", it, 0, maxIn.toFixed(3), 0.001)}
  </div>
  <div class="sec"><h3>화면 위치 <small>화면을 끌면 이동, 휠로 확대</small></h3>
    ${slider("가로", "x", it, 0, 1, 0.001)}${slider("세로", "y", it, 0, 1, 0.001)}${slider("확대", "zoom", it, 1, 4, 0.01)}
    <div class="btnrow"><button class="btn sm" id="btnCenter">가운데로</button></div>
  </div>
  <div class="sec"><h3>속도 <small>원본이 60프레임이라 50%까지 부드러워요</small></h3><div class="pick">${[1, 0.75, 0.5, 0.4].map(v => `<button class="chip ${Math.abs(sp - v) < 1e-3 ? "on" : ""}" data-sp="${v}">${Math.round(v * 100)}%</button>`).join("")}</div></div>
  <div class="sec"><h3>컷 편집</h3><div class="btnrow"><button class="btn sm" id="btnSplit">지금 위치에서 나누기 (S)</button><button class="btn sm danger" id="btnDelShot">이 컷 지우기 (Delete)</button></div>
    <p class="hint" style="margin:6px 0 0">다른 블록 위로 끌어다 놓으면 두 컷의 영상이 서로 바뀌어요. 컷 길이(레퍼런스 호흡)는 그대로예요.</p></div>
  <div class="sec"><h3>손떨림 보정 <small>${it.stab ? (st && st.ready ? "미리보기 적용됨" : "미리보기 만드는 중…") : "꺼짐"}</small></h3>
    <div class="row full"><label>사용</label><label class="tog"><input type="checkbox" data-k="stab" ${it.stab ? "checked" : ""}><span>${it.stab ? "켜짐" : "꺼짐"}</span></label></div>
    ${slider("부드럽게", "stabSmooth", { stabSmooth: it.stabSmooth || 20 }, 5, 60, 1)}
    <p class="hint" style="margin:0">완성본에서는 원본 화질로 다시 분석해 적용합니다. 화면 가장자리가 살짝 확대돼요.</p>
    <div class="slow-fix"><span>보정해도 흔들리면 느리게 (흔들림도 같이 느려져 덜 보여요)</span>
      <div class="pick">${[1, 0.75, 0.5, 0.4].map(v => `<button class="chip ${Math.abs(sp - v) < 1e-3 ? "on" : ""}" data-sp="${v}">${v === 1 ? "보통" : Math.round(v * 100) + "%"}</button>`).join("")}</div></div>
  </div>
  ${r.audio === "clips" && S.sel.kind === "shot" ? `<div class="sec"><h3>현장음 크기</h3>${slider("볼륨", "vol", it, 0, 4, 0.01)}</div>` : ""}
  <div class="sec"><h3>이 컷 색</h3><button class="btn sm" id="goColor">색 탭에서 이 컷만 보정하기</button></div>`;
  bindInputs(b, it, (k) => {
    if (k === "in") { $(".seg-used", b).style.left = it.in / s.dur * 100 + "%"; seek(it.t0); }
    if (k === "stab" || k === "stabSmooth") { if (it.stab) requestStab(it); renderInspector(); renderTimeline(); }
  });
  const bar = $("#inbar"); let dragging = false;
  const setIn = e => { const bb = bar.getBoundingClientRect(); const v = Math.min(maxIn, Math.max(0, (e.clientX - bb.left) / bb.width * s.dur - seg / 2)); it.in = +v.toFixed(3); $(".seg-used", b).style.left = it.in / s.dur * 100 + "%"; $$('[data-k="in"]', b).forEach(o => o.value = o.type === "number" ? it.in.toFixed(3) : it.in); seek(Math.max(S.t, it.t0) < it.t1 ? Math.max(S.t, it.t0) : it.t0); scheduleSave(); };
  bar.onpointerdown = e => { S.undo.push(snapshot()); dragging = true; bar.setPointerCapture(e.pointerId); setIn(e); };
  bar.onpointermove = e => dragging && setIn(e); bar.onpointerup = () => { dragging = false; if (it.stab) requestStab(it); };
  $("#btnCenter").onclick = () => mutate(() => { it.x = 0.5; it.y = 0.5; it.zoom = 1; });
  $$("[data-sp]", b).forEach(c => c.onclick = () => { mutate(() => { it.speed = +c.dataset.sp; it.in = +Math.max(0, Math.min(+it.in, s.dur - d * it.speed - 0.05)).toFixed(3); }); if (it.stab) requestStab(it); });
  $("#btnSplit").onclick = splitSel; $("#btnDelShot").onclick = deleteSel;
  $("#goColor").onclick = () => { S.tab = "color"; S.colorScope = "shot"; $$("#inspTabs button").forEach(x => x.classList.toggle("on", x.dataset.tab === "color")); renderInspector(); };
}
async function requestStab(it) {
  const key = stabKey(it); if (S.stab[key] && (S.stab[key].ready || S.stab[key].wait)) return;
  S.stab[key] = { wait: true };
  const j = await (await fetch("/api/stab_preview", { method: "POST", body: JSON.stringify({ src: it.src, in: it.in, dur: segOf(it), smooth: it.stabSmooth || 20 }) })).json();
  const poll = async () => { const s = await (await fetch("/api/stab_status?key=" + j.key)).json(); if (s.ready) { S.stab[key] = { ready: true, url: s.url }; toast("손떨방 미리보기가 준비됐어요"); renderInspector(); } else setTimeout(poll, 1000); };
  poll();
}
function inspColor(b, r) {
  const it = S.sel && S.sel.kind !== "text" ? findItem(S.sel.uid) : null;
  let scope = S.colorScope; if (scope === "shot" && !it) scope = "reel";
  const target = scope === "shot" ? (it.color = it.color || {}) : scope === "reel" ? (r.color = r.color || {}) : (S.project.color = S.project.color || {});
  const eff = lookFor(scope === "shot" ? it : null);
  const view = {}; for (const k of LOOK_KEYS) view[k] = target[k] ?? eff[k];
  b.innerHTML = `
  <div class="sec"><h3>어디에 적용할까요</h3><div class="pick">
    <button class="chip ${scope === "shot" ? "on" : ""}" data-sc="shot" ${it ? "" : "disabled"}>이 컷만</button>
    <button class="chip ${scope === "reel" ? "on" : ""}" data-sc="reel">이 릴스 전체</button>
    <button class="chip ${scope === "all" ? "on" : ""}" data-sc="all">5편 모두</button></div>
    <p class="hint" style="margin:0">5편 모두 → 릴스 → 컷 순서로 겹쳐서 적용돼요. 기본은 따뜻한 골든 톤(A안)이에요.</p></div>
  <div class="sec"><h3>빛</h3>${slider("노출", "exposure", view, -2, 2, 0.01)}${slider("대비", "contrast", view, 0.5, 1.8, 0.01)}${slider("어두운 곳", "shadows", view, -0.3, 0.3, 0.005)}${slider("밝은 곳", "highlights", view, -0.4, 0.4, 0.005)}</div>
  <div class="sec"><h3>색</h3>${slider("색온도", "temp", view, -1, 1, 0.01, "temp")}${slider("색조", "tint", view, -1, 1, 0.01, "tint")}${slider("채도", "saturation", view, 0, 2, 0.01)}${slider("웜 룩", "look", view, 0, 2, 0.01)}</div>
  <div class="sec lens"><h3>렌즈 필터 <small>렌즈 앞에 대는 필터 느낌 · 이 릴스 전체</small></h3>
    <div class="pick">${[["", "없음"], ...FILTERS.order.map(k => [k, FILTERS.types[k].name])].map(([k, n]) => `<button class="chip ${(r.filter?.type || "") === k ? "on" : ""}" data-ft="${k}">${n}</button>`).join("")}</div>
    ${r.filter && FILTERS.types[r.filter.type] ? `<p class="hint" style="margin:6px 0">${FILTERS.types[r.filter.type].desc}</p>
    <div class="pick">${FILTERS.strengths.map(([v, n]) => `<button class="chip ${Math.abs((+r.filter.strength || 0.25) - v) < 1e-3 ? "on" : ""}" data-fs="${v}">${n}</button>`).join("")}</div>
    <div class="btnrow"><button class="btn sm" id="fAll">5편 모두 이 필터로</button></div>` : ""}
  </div>
  <div class="btnrow"><button class="btn sm" id="cReset">${scope === "shot" ? "이 컷 보정 지우기" : scope === "reel" ? "이 릴스 보정 지우기" : "기본값(A안)으로"}</button><button class="btn sm" id="cCopy">복사</button><button class="btn sm" id="cPaste">붙여넣기</button></div>`;
  $$("[data-sc]", b).forEach(c => c.onclick = () => { S.colorScope = c.dataset.sc; renderInspector(); });
  $$("[data-ft]", b).forEach(c => c.onclick = () => { mutate(() => { if (c.dataset.ft) r.filter = { type: c.dataset.ft, strength: r.filter?.strength || 0.25 }; else delete r.filter; }); renderInspector(); });
  $$("[data-fs]", b).forEach(c => c.onclick = () => { mutate(() => { r.filter.strength = +c.dataset.fs; }); renderInspector(); });
  if ($("#fAll")) $("#fAll").onclick = () => { mutate(() => { for (const x of S.project.reels) x.filter = { ...r.filter }; }); toast("5편 모두 같은 렌즈 필터를 넣었어요"); };
  bindInputs(b, target);
  $("#cReset").onclick = () => mutate(() => { for (const k of LOOK_KEYS) delete target[k]; });
  $("#cCopy").onclick = () => { S.clip = { ...view }; toast("색을 복사했어요"); };
  $("#cPaste").onclick = () => { if (!S.clip) return toast("먼저 복사하세요"); mutate(() => Object.assign(target, S.clip)); };
}
function fontFamily(file) { return "F_" + file.replace(/\W/g, "_"); }
function inspText(b, r) {
  const list = r.texts || [];
  const it = S.sel && S.sel.kind === "text" ? findItem(S.sel.uid) : null;
  const fonts = S.project.fonts;
  b.innerHTML = `
  <div class="sec"><h3>자막 목록 <small>${list.length}개</small></h3><div class="tlist">${list.map(t => `<div class="titem ${it && it.uid === t.uid ? "on" : ""}" data-u="${t.uid}"><span>${esc(t.text.replace(/\n/g, " / "))}</span><small>${t.t0.toFixed(2)}s</small></div>`).join("")}</div>
  <div class="btnrow"><button class="btn sm" id="tAdd">지금 위치에 자막 추가</button>${it ? `<button class="btn sm" id="tDup">복제</button><button class="btn sm danger" id="tDel">삭제</button>` : ""}</div></div>
  ${it ? `<div class="sec"><h3>글</h3><textarea data-k="text">${esc(it.text)}</textarea></div>
  <div class="sec"><h3>글꼴</h3>
    <div class="row full"><label>글꼴</label><select data-k="font">${Object.entries(fonts).map(([n, f]) => `<option value="${f}" ${f === it.font ? "selected" : ""}>${n}</option>`).join("")}</select></div>
    ${slider("크기", "size", it, 8, 260, 1)}${slider("줄 간격", "lineH", it, 0.7, 2, 0.01)}
    <div class="row full"><label>색</label><input type="color" data-k="color" value="${it.color || "#ffffff"}"></div>
    ${slider("그림자", "shadow", it, 0, 1, 0.01)}${slider("나타나기", "fade", it, 0, 1, 0.01)}</div>
  <div class="sec"><h3>위치 <small>화면에서 끌어도 돼요</small></h3>${slider("가로", "x", it, 0, 1, 0.001)}${slider("세로", "y", it, 0, 1, 0.001)}
    <div class="btnrow"><button class="btn sm" id="tCenter">가로 가운데</button><button class="btn sm" id="tAll">같은 줄 자막 모두 이 위치로</button></div></div>
  <div class="sec"><h3>시간</h3>${slider("시작", "t0", it, 0, r.dur, 0.01)}${slider("끝", "t1", it, 0, r.dur, 0.01)}
    <div class="btnrow"><button class="btn sm" id="tIn">시작 = 지금</button><button class="btn sm" id="tOut">끝 = 지금</button></div></div>` : `<p class="empty">자막을 고르면 글, 글꼴, 위치, 시간을 바꿀 수 있어요. 화면의 자막을 직접 끌어도 됩니다.</p>`}`;
  $$(".titem", b).forEach(e => e.onclick = () => { const t = findItem(e.dataset.u); select("text", t.uid, true); seek(t.t0 + 0.01); });
  $("#tAdd").onclick = () => { const nt = { uid: Math.random().toString(16).slice(2, 10), text: "새 자막", t0: +S.t.toFixed(2), t1: Math.min(r.dur, +(S.t + 2).toFixed(2)), font: "NanumSquareNeo-cBd.ttf", size: r.w > r.h ? 56 : 46, x: 0.5, y: 0.5, color: "#ffffff", lineH: 1.18, shadow: 0.5, fade: 0, lane: 0 };
    mutate(() => { r.texts = r.texts || []; r.texts.push(nt); }); select("text", nt.uid, true); };
  if (!it) return;
  bindInputs(b, it, (k) => { if (k === "t0" || k === "t1" || k === "text") renderTimeline(); });
  $("#tDel").onclick = () => { mutate(() => { r.texts = r.texts.filter(t => t.uid !== it.uid); }); S.sel = null; renderInspector(); };
  $("#tDup").onclick = () => { const c = { ...it, uid: Math.random().toString(16).slice(2, 10), t0: it.t1, t1: Math.min(r.dur, it.t1 + (it.t1 - it.t0)) }; mutate(() => r.texts.push(c)); select("text", c.uid, true); };
  $("#tCenter").onclick = () => mutate(() => { it.x = 0.5; });
  $("#tAll").onclick = () => mutate(() => { for (const t of r.texts) if ((t.lane || 0) === (it.lane || 0)) { t.x = it.x; t.y = it.y; t.size = it.size; t.font = it.font; } });
  $("#tIn").onclick = () => mutate(() => { it.t0 = +S.t.toFixed(3); });
  $("#tOut").onclick = () => mutate(() => { it.t1 = +S.t.toFixed(3); });
}
function inspReel(b, r) {
  b.innerHTML = `
  <div class="sec"><h3>릴스 정보</h3>
    <div class="row full"><label>이름</label><input class="num" data-k="name" value="${esc(r.name)}"></div>
    <div class="row full"><label>화면</label><span>${r.w}×${r.h} · ${r.dur.toFixed(3)}초 (레퍼런스와 같음)</span></div>
    <div class="row full"><label>소리</label><select data-k="audio"><option value="ref" ${r.audio === "ref" ? "selected" : ""}>레퍼런스 소리</option><option value="clips" ${r.audio === "clips" ? "selected" : ""}>촬영본 현장음</option></select></div>
    ${r.audio === "ref" ? slider("소리 크기 dB", "refGain", { refGain: r.refGain || 0 }, -12, 12, 0.5) : slider("전체 소리 dB", "masterGain", r, -12, 12, 0.5)}
    ${r.grid ? `${slider("선 두께", "line", r.grid, 0, 20, 1)}<div class="row full"><label>선 색</label><input type="color" data-k="lineColor" value="${r.grid.lineColor}"></div>` : ""}
  </div>
  <div class="sec"><h3>내보내기</h3><div id="renderBox"></div>
    <div class="btnrow"><button class="btn sm" id="rPrev">빠른 렌더(절반 화질)</button><button class="btn sm hot" id="rFull">완성본 렌더</button><button class="btn sm" id="rOpen">완성 폴더 열기</button></div></div>
  <div class="sec"><h3>되돌리기 지점 <small>자동 저장 사본</small></h3><div class="blist" id="bkList"><span class="hint">불러오는 중…</span></div></div>
  <div class="sec"><h3>단축키</h3><p class="hint" style="margin:0;line-height:1.8">Space 재생 · ←/→ 1프레임 · Shift+←/→ 1초 · Home 처음 · [ ] 쓸 구간 1프레임 이동 · Ctrl+Z 되돌리기 · Ctrl+Shift+Z 다시 · R 레퍼런스 비교 · G 안전 영역 · 1~5 릴스 바꾸기 · Delete 자막 삭제</p></div>`;
  bindInputs(b, r, k => { if (k === "audio" || k === "name") { renderTabs(); renderInspector(); } });
  if (r.grid) bindInputs(b, r.grid);
  $("#rPrev").onclick = () => startRender(true); $("#rFull").onclick = () => startRender(false);
  $("#rOpen").onclick = () => fetch("/api/open", { method: "POST", body: JSON.stringify({ path: "../완성" }) });
  renderRenderBox();
  fetch("/api/backups").then(x => x.json()).then(list => {
    const el = $("#bkList"); if (!el) return; el.innerHTML = list.length ? "" : `<span class="hint">아직 사본이 없어요</span>`;
    for (const n of list) { const m = n.match(/(\d{8})_(\d{2})(\d{2})(\d{2})/); const bt = document.createElement("button");
      bt.textContent = m ? `${m[1].slice(4, 6)}/${m[1].slice(6)} ${m[2]}:${m[3]}:${m[4]} 로 되돌리기` : n;
      bt.onclick = async () => { await fetch("/api/restore", { method: "POST", body: JSON.stringify({ name: n }) }); S.mtime = 0; toast("그 시점으로 되돌렸어요"); };
      el.appendChild(bt); }
  });
}
/* 렌더 남은 시간: 렌더가 적어 둔 시작 시각(rstart)으로 계산, 없으면 화면이 본 진행 속도로 어림 */
const RPROG = {};
function mmss(sec) { sec = Math.max(0, Math.round(sec)); const m = Math.floor(sec / 60), s = sec % 60; return m ? `${m}분 ${s}초` : `${s}초`; }
function renderEta(id) {
  const st = S.renderState[id]; if (!st) return null;
  const run = st.state === "렌더링" || st.state === "준비" || st.state === "대기";
  if (!run) { delete RPROG[id]; if (st.state === "완료" && st.started && st.ended) return { done: true, took: st.ended - st.started }; return null; }
  const now = Date.now() / 1000, pct = +st.pct || 0;
  const p = RPROG[id] || (RPROG[id] = { t: now, pct });
  if (pct < p.pct) { p.t = now; p.pct = pct; }
  let left = null;
  if (st.rstart && pct >= 3) left = (now - st.rstart) * (100 - pct) / pct;
  else if (pct - p.pct >= 3) left = (now - p.t) * (100 - pct) / (pct - p.pct);
  return { run: true, pct, left, elapsed: st.started ? now - st.started : null, prep: st.state !== "렌더링" };
}
function etaText(id) {
  const e = renderEta(id); if (!e) return "";
  if (e.done) return `뽑는 데 ${mmss(e.took)} 걸렸어요`;
  if (e.prep) return "뽑을 준비 중…";
  return `뽑는 중 ${e.pct}% · ` + (e.left != null ? `약 ${mmss(e.left)} 남음` : "남은 시간 계산 중…");
}
function renderRenderBox() {
  const el = $("#renderBox"); if (!el) return; const st = S.renderState[reel().id];
  if (!st) { el.innerHTML = `<p class="hint" style="margin:0 0 6px">아직 렌더하지 않았어요.</p>`; return; }
  el.innerHTML = `<div class="prog"><i style="width:${st.pct || 0}%"></i></div><p class="hint" style="margin:0 0 6px">${esc(st.state || "")} ${st.pct != null ? st.pct + "%" : ""} · ${esc(st.state === "실패" ? (st.msg || "").slice(-200) : (st.out ? st.out.split(/[\\/]/).pop() : st.msg || ""))} <span style="opacity:.6">${st.time || ""}</span></p>` + (etaText(reel().id) ? `<p class="eta">${etaText(reel().id)}${renderEta(reel().id).elapsed != null && renderEta(reel().id).run ? ` <small>(시작한 지 ${mmss(renderEta(reel().id).elapsed)})</small>` : ""}</p>` : "");
}
function cycleBefore() { S.before = (S.before + 1) % 3; $("#btnBefore").classList.toggle("on", S.before > 0); toast(["보정 비교 끔", "반반 비교: 왼쪽이 보정 전", "보정 전(소니 LUT만)만 보기"][S.before]); }
function toggleSnap() { S.snap = !S.snap; $("#btnSnap").classList.toggle("on", S.snap); toast(S.snap ? "박자·컷에 달라붙기 켬" : "달라붙기 끔"); }
async function renderAll() {
  if (S.pending) await saveNow();
  const j = await (await fetch("/api/render_all", { method: "POST", body: "{}" })).json();
  toast(j.ok ? "5편을 차례로 완성 화질(50Mbps)로 뽑기 시작했어요" : j.msg);
}
/* ───────── 검수 ───────── */
const RV = { ri: 0 };
async function openReview(ri) {
  pause(); RV.ri = ri; const r = S.project.reels[ri]; const num = r.id.slice(1);
  const outs = await (await fetch("/api/outputs")).json();
  const fin = outs.filter(o => o.name.startsWith(`0${num}_`)), pre = outs.filter(o => o.name.startsWith(`미리보기_${num}_`));
  const pick = (fin.length ? fin : pre).sort((a, b) => b.mtime - a.mtime)[0];
  $("#rvTabs").innerHTML = S.project.reels.map((x, i) => `<button class="chip ${i === ri ? "on" : ""}" data-i="${i}">${esc(x.name)}</button>`).join("");
  $$("#rvTabs .chip").forEach(c => c.onclick = () => openReview(+c.dataset.i));
  const vo = $("#rvOut"), vr = $("#rvRef");
  if (pick) { vo.src = "/out/" + encodeURIComponent(pick.name) + "?t=" + pick.mtime; $("#rvInfo").textContent = `${pick.name} · ${fin.length ? "완성본" : "빠른 렌더(절반 화질)"} · ${new Date(pick.mtime * 1000).toLocaleTimeString()}`; }
  else { vo.removeAttribute("src"); vo.load(); $("#rvInfo").textContent = "아직 렌더한 파일이 없어요. '이 릴스 렌더'나 '빠른 렌더'를 먼저 눌러 주세요."; }
  vr.src = "/media/" + r.ref; $("#review").hidden = false; rvSound();
}
function rvSound() { const ref = $("#rvRefSound").checked; $("#rvOut").muted = ref; $("#rvRef").muted = !ref; }
(function () {
  const vo = $("#rvOut"), vr = $("#rvRef");
  $("#rvClose").onclick = () => { vo.pause(); vr.pause(); $("#review").hidden = true; };
  $("#rvPlay").onclick = () => { if (vo.paused) { vr.currentTime = vo.currentTime; vo.play(); vr.play(); } else { vo.pause(); vr.pause(); } };
  $("#rvRefSound").onchange = rvSound;
  $("#rvSeek").oninput = e => { const t = +e.target.value / 1000 * (vo.duration || 0); vo.currentTime = t; vr.currentTime = t; };
  vo.ontimeupdate = () => { $("#rvTc").textContent = fmt(vo.currentTime); if (vo.duration) $("#rvSeek").value = vo.currentTime / vo.duration * 1000; if (!vo.paused && Math.abs(vr.currentTime - vo.currentTime) > 0.12) vr.currentTime = vo.currentTime; $("#rvPlay").textContent = vo.paused ? "▶" : "❚❚"; };
  vo.onended = () => { vr.pause(); $("#rvPlay").textContent = "▶"; };
  addEventListener("keydown", e => { if (e.key === "Escape" && !$("#review").hidden) $("#rvClose").click(); });
})();
async function startRender(preview) {
  if (S.pending) await saveNow();
  const j = await (await fetch("/api/render", { method: "POST", body: JSON.stringify({ id: reel().id, preview }) })).json();
  toast(j.ok ? (preview ? "빠른 렌더를 시작했어요" : "완성본 렌더를 시작했어요 — 완성 폴더에 저장돼요") : j.msg);
  S.tab = "reel"; $$("#inspTabs button").forEach(x => x.classList.toggle("on", x.dataset.tab === "reel")); renderInspector();
}

/* ───────── 타임라인 ───────── */
function renderTimeline() {
  const r = reel(), pps = S.pps, tr = $("#tracks"), W = r.dur * pps;
  $("#tlInner").style.width = (W + 92 + 40) + "px";
  // 눈금
  const ru = $("#ruler"); ru.innerHTML = "";
  const stepMajor = pps > 150 ? 0.5 : pps > 60 ? 1 : 2;
  for (let t = 0; t <= r.dur + 0.001; t += stepMajor / 2) {
    const d = document.createElement("div"); const major = Math.abs(t / stepMajor - Math.round(t / stepMajor)) < 1e-6;
    d.className = "tick" + (major ? "" : " minor"); d.style.left = (t * pps) + "px"; if (major) d.textContent = t.toFixed(stepMajor < 1 ? 1 : 0) + "s"; ru.appendChild(d);
  }
  const bt = S.beats[r.id] || {};
  for (const b of bt.beats || []) { const d = document.createElement("i"); d.className = "beat"; d.style.left = b * pps + "px"; d.title = `박자 ${b.toFixed(2)}초`; ru.appendChild(d); }
  for (const b of bt.onsets || []) { const d = document.createElement("i"); d.className = "beat onset"; d.style.left = b * pps + "px"; d.title = `강한 박 ${b.toFixed(2)}초`; ru.appendChild(d); }
  tr.innerHTML = "";
  const refCuts = r.refCuts || [];
  const track = (name, cls = "") => { const t = document.createElement("div"); t.className = "track " + cls; t.innerHTML = `<div class="tname">${name}</div>`; for (const c of refCuts) { const m = document.createElement("i"); m.className = "refcut"; m.style.left = c * pps + "px"; t.appendChild(m); } tr.appendChild(t); return t; };
  const vt = track(r.grid ? "배경" : "영상");
  for (const b of bt.onsets || []) { const m = document.createElement("i"); m.className = "beatline"; m.style.left = b * pps + "px"; vt.appendChild(m); }
  r.shots.forEach((s, i) => vt.appendChild(block(s, "shot", i, r.shots)));
  if (r.grid) {
    const lanes = ["00", "01", "02", "10", "12", "20", "21", "22"];
    lanes.forEach((cell, n) => { const t = track(`칸 ${n + 1}`, "small"); const items = r.grid.items.filter(x => x.cell === cell).sort((a, b) => a.t0 - b.t0); items.forEach((it, i) => t.appendChild(block(it, "cell", i, items))); });
  }
  const lanes = [...new Set((r.texts || []).map(t => t.lane || 0))].sort((a, b) => a - b); if (!lanes.length) lanes.push(0);
  lanes.forEach(l => { const t = track(lanes.length > 1 ? `자막 ${l + 1}` : "자막", "small"); (r.texts || []).filter(x => (x.lane || 0) === l).forEach(x => t.appendChild(block(x, "text"))); });
  const at = track(r.audio === "ref" ? "레퍼런스 소리" : "현장음");
  drawWave(at, r);
  if (r.audio === "clips") {   // 효과음 줄: 겹치는 것은 아래 줄로
    const list = [...sfxList(r)].sort((a, b) => a.t0 - b.t0); const ends = [];
    for (const e of list) { let l = ends.findIndex(x => x <= e.t0 + 1e-6); if (l < 0) { l = ends.length; ends.push(0); } ends[l] = e.t0 + e.dur; e._lane = l; }
    const nl = Math.max(1, ends.length);
    for (let l = 0; l < nl; l++) {
      const t = track(l === 0 ? "효과음" : "", "small sfx");
      if (l === 0) { const tn = $(".tname", t); tn.innerHTML = `효과음 <button class="addfx" title="효과음 넣기">+</button><i id="mixState"></i>`; $(".addfx", tn).onclick = ev => { ev.stopPropagation(); select("sfxadd", "", true); }; }
      list.filter(e => e._lane === l).forEach(e => t.appendChild(sfxBlock(e)));
    }
  }
  placePlayhead();
}
function block(it, kind, idx, siblings) {
  const pps = S.pps; const d = document.createElement("div");
  d.className = "blk" + (kind === "text" ? " txt" : "") + (S.sel && S.sel.uid === it.uid ? " sel" : "");
  d.dataset.uid = it.uid; d.dataset.kind = kind; d.style.left = it.t0 * pps + "px"; d.style.width = Math.max(2, (it.t1 - it.t0) * pps) + "px";
  if (kind !== "text") { const s = S.sources[it.src]; if (s) d.style.backgroundImage = `url(/media/${s.thumb})`; d.innerHTML = `<span>${it.src}</span>${it.stab ? `<b class="badge">손떨방</b>` : ""}${(+it.speed || 1) !== 1 ? `<b class="spd">${Math.round(it.speed * 100)}%</b>` : ""}`; }
  else d.innerHTML = `<span>${esc(it.text.replace(/\n/g, " / "))}</span>`;
  d.title = `${kind === "text" ? it.text : it.src} · ${it.t0.toFixed(2)}–${it.t1.toFixed(2)}초`;
  d.addEventListener("pointerdown", e => {
    if (e.target.classList.contains("edge")) return;
    select(kind, it.uid, true); if (S.t < it.t0 || S.t >= it.t1) seek(it.t0 + 0.001);
    if (kind === "text") dragMove(e, it, d); else swapDrag(e, it, kind);
  });
  // 경계 끌기
  const L = document.createElement("i"), R = document.createElement("i"); L.className = "edge l"; R.className = "edge r"; d.append(L, R);
  const edge = (side) => (e) => {
    e.stopPropagation(); S.undo.push(snapshot()); S.redo = []; const x0 = e.clientX; const o0 = it.t0, o1 = it.t1;
    const prev = kind === "shot" && siblings ? siblings[idx - 1] : null, next = kind === "shot" && siblings ? siblings[idx + 1] : null;
    const sib = kind === "cell" ? siblings : null;
    const mv = ev => {
      let dt = (ev.clientX - x0) / S.pps; dt = Math.round(dt * FPS) / FPS; const r = reel();
      if (side === "l") {
        let lo = prev ? prev.t0 + 0.2 : 0; if (sib && idx > 0) lo = sib[idx - 1].t1; if (kind === "shot" && !prev) lo = 0;
        const nv = Math.min(o1 - 0.1, Math.max(lo, snapT(o0 + dt, it.uid))); if (kind === "shot" && !prev) return; it.t0 = +nv.toFixed(3); if (prev) prev.t1 = it.t0;
      } else {
        let hi = next ? next.t1 - 0.2 : r.dur; if (sib && idx < sib.length - 1) hi = sib[idx + 1].t0; if (kind === "shot" && !next) return;
        const nv = Math.max(o0 + 0.1, Math.min(hi, snapT(o1 + dt, it.uid))); it.t1 = +nv.toFixed(3); if (next) next.t0 = it.t1;
      }
      seek(side === "l" ? it.t0 : it.t1 - 0.001); drawTimelinePositions(); scheduleSave();
    };
    const up = () => { removeEventListener("pointermove", mv); removeEventListener("pointerup", up); renderTimeline(); renderInspector(); };
    addEventListener("pointermove", mv); addEventListener("pointerup", up);
  };
  L.addEventListener("pointerdown", edge("l")); R.addEventListener("pointerdown", edge("r"));
  if (kind !== "text") {
    d.addEventListener("dragover", e => { e.preventDefault(); d.classList.add("drop"); });
    d.addEventListener("dragleave", () => d.classList.remove("drop"));
    d.addEventListener("drop", e => { e.preventDefault(); d.classList.remove("drop"); const id = e.dataTransfer.getData("text/src"); if (id) { select(kind, it.uid, true); assignSource(id, it.uid); } });
  }
  return d;
}
/* ───────── 효과음 ───────── */
function sfxBlock(e) {
  const pps = S.pps; const d = document.createElement("div");
  d.className = "blk sfxb" + (e.off ? " off" : "") + (S.sel && S.sel.uid === e.uid ? " sel" : "");
  d.dataset.uid = e.uid; d.dataset.kind = "sfx"; d.style.left = e.t0 * pps + "px"; d.style.width = Math.max(4, e.dur * pps) + "px";
  d.innerHTML = `<span>${esc(e.name || "효과음")}</span>`; d.title = `${e.name || ""} · ${(+e.t0).toFixed(2)}초부터 ${(+e.dur).toFixed(2)}초 · ${(+e.vol || 0).toFixed(1)}dB`;
  const R = document.createElement("i"); R.className = "edge r"; d.append(R);
  d.addEventListener("pointerdown", ev => {
    const isEdge = ev.target === R; select("sfx", e.uid, true);
    const x0 = ev.clientX, o0 = +e.t0, od = +e.dur; let moved = false;
    const mv = m => { const dt = Math.round((m.clientX - x0) / S.pps * FPS) / FPS; if (!moved && Math.abs(m.clientX - x0) < 3) return;
      if (!moved) { S.undo.push(snapshot()); S.redo = []; moved = true; }
      if (isEdge) e.dur = +Math.max(0.1, od + dt).toFixed(3); else e.t0 = +Math.max(0, Math.min(reel().dur - 0.05, o0 + dt)).toFixed(3);
      drawTimelinePositions(); scheduleSave(); };
    const up = () => { removeEventListener("pointermove", mv); removeEventListener("pointerup", up); if (moved) { renderTimeline(); renderInspector(); } };
    addEventListener("pointermove", mv); addEventListener("pointerup", up);
  });
  return d;
}
const fxPreview = new Audio(); let fxStop = 0;
function playFx(file, from, len) { clearTimeout(fxStop); fxPreview.src = "/media/" + file; fxPreview.volume = +$("#monVol").value; fxPreview.currentTime = from || 0; fxPreview.play().catch(() => {}); fxStop = setTimeout(() => fxPreview.pause(), (len || 4) * 1000); }
function inspSfx(b, r) {
  const e = findItem(S.sel.uid);
  if (!e) { b.innerHTML = `<p class="empty">타임라인의 효과음 줄에서 효과음을 고르세요.</p>`; return; }
  const fd = (S.sfxFiles || []).find(f => f.file === e.file); const fdur = fd ? fd.dur : Math.max(60, e.in + e.dur);
  for (const k of ["fi", "fo", "hp", "lp", "lim", "vol", "in"]) if (e[k] === undefined) e[k] = k === "fi" ? 0.03 : k === "fo" ? 0.08 : 0;
  b.innerHTML = `<div class="fxpanel">
  <div class="sec"><h3>효과음 <small>${esc(e.file.split("/").pop())}</small></h3>
    <div class="row full"><label>이름</label><input class="num" data-k="name" value="${esc(e.name || "")}"></div>
    <div class="btnrow"><button class="btn sm" id="fxHear">이 소리만 듣기</button><button class="btn sm" id="fxOnOff">${e.off ? "꺼져 있음 → 켜기" : "켜져 있음 → 끄기"}</button></div>
  </div>
  <div class="sec"><h3>위치 <small>타임라인에서 끌어도 돼요</small></h3>
    ${slider("시작 시각(초)", "t0", e, 0, r.dur.toFixed(2), 0.01)}
    ${slider("길이(초)", "dur", e, 0.1, Math.max(0.2, Math.min(30, fdur)).toFixed(2), 0.01)}
    ${slider("원본에서 쓸 지점", "in", e, 0, Math.max(0.1, fdur - 0.1).toFixed(2), 0.01)}
  </div>
  <div class="sec"><h3>크기</h3>
    ${slider("크기 dB", "vol", e, -40, 40, 0.5)}
    ${slider("튀는 소리 누르기", "lim", e, 0, 1, 0.01)}
    <p class="hint" style="margin:4px 0 0">크기를 많이 올린 소리는 '튀는 소리 누르기'를 0.1~0.4 로 두면 찢어지지 않아요. 0 이면 끔.</p>
  </div>
  <div class="sec"><h3>다듬기</h3>
    ${slider("서서히 커짐(초)", "fi", e, 0, 2, 0.01)}${slider("서서히 작아짐(초)", "fo", e, 0, 3, 0.01)}
    ${slider("저음 자르기 Hz", "hp", e, 0, 1000, 10)}${slider("고음 자르기 Hz", "lp", e, 0, 16000, 100)}
    <p class="hint" style="margin:4px 0 0">고음 자르기를 낮추면 먼 곳·유리 너머 소리처럼 들려요. 0 이면 끔.</p>
  </div>
  <div class="sec"><div class="btnrow"><button class="btn sm" id="fxDup">복제</button><button class="btn sm danger" id="fxDel">지우기 (Delete)</button></div>
    <p class="hint" style="margin:6px 0 0">바꾸면 1~2초 뒤 미리보기 소리에 반영돼요. 완성본과 같은 소리예요.</p></div></div>`;
  bindInputs(b, e, k => { if (k === "t0" || k === "dur") drawTimelinePositions(); });
  $("#fxHear").onclick = () => playFx(e.file, +e.in, +e.dur);
  $("#fxOnOff").onclick = () => mutate(() => { e.off = !e.off; });
  $("#fxDup").onclick = () => mutate(() => { const n = JSON.parse(JSON.stringify(e)); delete n._lane; n.uid = uidNew(); n.t0 = +Math.min(r.dur - 0.1, +e.t0 + +e.dur).toFixed(3); r.sfx.push(n); S.sel = { kind: "sfx", uid: n.uid }; });
  $("#fxDel").onclick = () => mutate(() => { r.sfx = r.sfx.filter(x => x.uid !== e.uid); S.sel = null; });
}
async function inspSfxAdd(b, r) {
  b.innerHTML = `<div class="sec"><h3>효과음 넣기 <small>지금 재생 위치(${fmt(S.t)})에 들어가요</small></h3><div id="fxFiles"><span class="hint">불러오는 중…</span></div>
    <p class="hint" style="margin:8px 0 0">새 소리 파일은 작업 폴더의 sfx 폴더에 넣으면 여기에 나와요(mp3·wav·m4a).</p></div>`;
  try { S.sfxFiles = await (await fetch("/api/sfxlist")).json(); } catch (e) { S.sfxFiles = S.sfxFiles || []; }
  const el = $("#fxFiles"); if (!el) return; el.innerHTML = "";
  for (const f of S.sfxFiles) {
    const row = document.createElement("div"); row.className = "fxrow";
    row.innerHTML = `<span title="${esc(f.file)}">${esc(f.name)} <small>${f.dur.toFixed(1)}초</small></span><button class="btn sm">듣기</button><button class="btn sm hot">넣기</button>`;
    const [bh, ba] = $$("button", row);
    bh.onclick = () => playFx(f.file, 0, Math.min(6, f.dur));
    ba.onclick = () => mutate(() => { r.sfx = r.sfx || []; const n = { uid: uidNew(), name: f.name.replace(/_\d+$/, ""), file: f.file, t0: +S.t.toFixed(3), in: 0, dur: +Math.min(2, f.dur).toFixed(3), vol: 0, fi: 0.03, fo: 0.08 }; r.sfx.push(n); S.sel = { kind: "sfx", uid: n.uid }; });
    el.appendChild(row);
  }
}
function dragMove(e, it, el) {
  const x0 = e.clientX, o0 = it.t0, o1 = it.t1; let moved = false;
  const mv = ev => { const dt = Math.round((ev.clientX - x0) / S.pps * FPS) / FPS; if (!moved && Math.abs(ev.clientX - x0) < 3) return;
    if (!moved) { S.undo.push(snapshot()); S.redo = []; moved = true; }
    const len = o1 - o0; const nt = Math.max(0, Math.min(reel().dur - len, snapT(o0 + dt, it.uid))); it.t0 = +nt.toFixed(3); it.t1 = +(nt + len).toFixed(3); drawTimelinePositions(); scheduleSave(); };
  const up = () => { removeEventListener("pointermove", mv); removeEventListener("pointerup", up); if (moved) { renderTimeline(); renderInspector(); } };
  addEventListener("pointermove", mv); addEventListener("pointerup", up);
}
function drawTimelinePositions() {
  const pps = S.pps;
  $$(".blk").forEach(d => { const it = findItem(d.dataset.uid); if (!it) return; d.style.left = it.t0 * pps + "px"; d.style.width = Math.max(2, (it.t1 !== undefined ? it.t1 - it.t0 : it.dur) * pps) + "px"; });
}
function placePlayhead() { $("#playhead").style.left = (92 + S.t * S.pps) + "px";
  if (S.playing) { const sc = $("#tlScroll"), x = 92 + S.t * S.pps; if (x > sc.scrollLeft + sc.clientWidth - 60 || x < sc.scrollLeft) sc.scrollLeft = x - 120; } }
async function drawWave(track, r) {
  const c = document.createElement("canvas"); c.id = "wave"; const w = Math.round(r.dur * S.pps); c.width = w; c.height = 80; c.style.width = w + "px"; c.style.marginLeft = "0"; c.style.left = "92px"; track.appendChild(c);
  const url = "/media/" + r.ref; let peaks = S.waveCache[r.id];
  if (r.audio !== "ref") { const x = c.getContext("2d"); x.fillStyle = "rgba(243,199,122,.35)"; x.font = "22px Neo"; for (const s of r.shots) { const h = Math.min(38, Math.max(1.5, (s.vol ?? 1) * 12)); x.fillRect(s.t0 * S.pps + 2, 40 - h, (s.t1 - s.t0) * S.pps - 4, h * 2); } return; }
  if (!peaks) {
    try { const ab = await (await fetch(url)).arrayBuffer(); const ac = new OfflineAudioContext(1, 44100, 44100); const buf = await ac.decodeAudioData(ab);
      const ch = buf.getChannelData(0), n = 2000, blk = Math.floor(ch.length / n); peaks = new Float32Array(n);
      for (let i = 0; i < n; i++) { let m = 0; for (let j = 0; j < blk; j++) m = Math.max(m, Math.abs(ch[i * blk + j])); peaks[i] = m; }
      peaks.dur = buf.duration; S.waveCache[r.id] = peaks; } catch (e) { return; }
  }
  const x = c.getContext("2d"); const g = x.createLinearGradient(0, 0, w, 0); g.addColorStop(0, "#ff6a3d"); g.addColorStop(0.5, "#f3c77a"); g.addColorStop(1, "#8a5cff"); x.fillStyle = g;
  for (let px = 0; px < w; px++) { const t = px / S.pps; const i = Math.floor(t / peaks.dur * peaks.length); const v = peaks[Math.min(peaks.length - 1, i)] || 0; const h = Math.max(1, v * 76); x.fillRect(px, 40 - h / 2, 1, h); }
}
(function rulerScrub() {
  const ru = $("#ruler"); let d = false;
  const set = e => { const b = ru.getBoundingClientRect(); seek((e.clientX - b.left) / S.pps); };
  ru.addEventListener("pointerdown", e => { d = true; ru.setPointerCapture(e.pointerId); set(e); });
  ru.addEventListener("pointermove", e => d && set(e)); ru.addEventListener("pointerup", () => d = false);
  $("#tracks").addEventListener("pointerdown", e => { if (e.target.classList.contains("track")) { const b = e.target.getBoundingClientRect(); seek((e.clientX - b.left) / S.pps); } });
})();

/* ───────── 조작 ───────── */
function refreshAll() { renderTabs(); renderBin(); renderTimeline(); renderInspector(); }
function bindUI() {
  $("#btnPlay").onclick = () => S.playing ? pause() : play();
  $("#btnStart").onclick = () => seek(0);
  $("#btnPrev").onclick = () => { pause(); seek(S.t - 1 / FPS); };
  $("#btnNext").onclick = () => { pause(); seek(S.t + 1 / FPS); };
  $("#btnLoop").onclick = () => { S.loop = !S.loop; $("#btnLoop").classList.toggle("on", S.loop); };
  $("#chkRef").onchange = e => { S.refMode = e.target.checked; placeWipe(); };
  $("#chkSafe").onchange = e => { S.safe = e.target.checked; };
  $("#monVol").oninput = e => { refAudio.volume = +e.target.value; };
  $("#btnRender").onclick = () => startRender(false); $("#btnPreviewRender").onclick = () => startRender(true);
  $("#btnRenderAll").onclick = renderAll; $("#btnReview").onclick = () => openReview(S.ri);
  $("#zIn").onclick = () => setZoom((S.vz || 1) * 1.25); $("#zOut").onclick = () => setZoom((S.vz || 1) / 1.25); $("#zFit").onclick = () => setZoom(1);
  $("#btnBefore").onclick = cycleBefore; $("#btnSnap").onclick = toggleSnap;
  $$("#binCols button").forEach(b => b.onclick = () => { S.binCols = +b.dataset.c; $$("#binCols button").forEach(x => x.classList.toggle("on", x === b)); renderBin(); });
  $("#btnBrowser").onclick = openBrowser; $("#brClose").onclick = closeBrowser;
  $$("#brFilter button").forEach(b => b.onclick = () => { S.brFilter = b.dataset.f; $$("#brFilter button").forEach(x => x.classList.toggle("on", x === b)); openBrowser(); });
  addEventListener("keydown", e => { if (e.key === "Escape" && !$("#browser").hidden) closeBrowser(); });
  $$("#binFilter button").forEach(b => b.onclick = () => { S.binFilter = b.dataset.f; $$("#binFilter button").forEach(x => x.classList.toggle("on", x === b)); renderBin(); });
  $$("#inspTabs button").forEach(b => b.onclick = () => { S.tab = b.dataset.tab; $$("#inspTabs button").forEach(x => x.classList.toggle("on", x === b)); renderInspector(); });
  $("#tlZoom").oninput = e => { S.pps = +e.target.value; renderTimeline(); };
  $("#zoomIn").onclick = () => { S.pps = Math.min(400, S.pps * 1.25); $("#tlZoom").value = S.pps; renderTimeline(); };
  $("#zoomOut").onclick = () => { S.pps = Math.max(20, S.pps / 1.25); $("#tlZoom").value = S.pps; renderTimeline(); };
  addEventListener("resize", fitScreen);
  addEventListener("keydown", e => {
    const k = e.key;
    const tg = e.target && e.target.matches ? e.target : null;
    const typing = tg && (tg.matches("textarea, select") || (tg.matches("input") && !["range", "checkbox", "color"].includes(tg.type)));
    if (typing) return;
    if (tg && tg.matches("input") && (e.ctrlKey || e.metaKey || k === " ")) tg.blur();
    if (k === " ") { e.preventDefault(); S.playing ? pause() : play(); }
    else if (k === "ArrowLeft") { e.preventDefault(); pause(); seek(S.t - (e.shiftKey ? 1 : 1 / FPS)); }
    else if (k === "ArrowRight") { e.preventDefault(); pause(); seek(S.t + (e.shiftKey ? 1 : 1 / FPS)); }
    else if (k === "Home") seek(0);
    else if (k === "End") seek(reel().dur);
    else if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === "z") { e.preventDefault(); e.shiftKey ? redo() : undo(); }
    else if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === "y") { e.preventDefault(); redo(); }
    else if (k === "\\") cycleBefore();
    else if (k === "n" || k === "N") toggleSnap();
    else if (k === "i" || k === "I") monMark();
    else if (k === "Enter") monPut();
    else if ((k === "s" || k === "S") && !e.ctrlKey && !e.metaKey && S.sel && S.sel.kind !== "text") splitSel();
    else if ((k === "Delete" || k === "Backspace") && S.sel && (S.sel.kind === "shot" || S.sel.kind === "cell")) deleteSel();
    else if ((k === "=" || k === "+") && !e.ctrlKey) setZoom((S.vz || 1) * 1.25);
    else if (k === "-" && !e.ctrlKey) setZoom((S.vz || 1) / 1.25);
    else if (k === "0" && !e.ctrlKey) setZoom(1);
    else if (k === "r" || k === "R") { S.refMode = !S.refMode; $("#chkRef").checked = S.refMode; placeWipe(); }
    else if (k === "g" || k === "G") { S.safe = !S.safe; $("#chkSafe").checked = S.safe; }
    else if (/^[1-5]$/.test(k) && +k <= S.project.reels.length) switchReel(+k - 1);
    else if ((k === "[" || k === "]") && S.sel && S.sel.kind !== "text") { const it = findItem(S.sel.uid); const s = S.sources[it.src]; mutate(() => { it.in = +Math.max(0, Math.min(s.dur - (it.t1 - it.t0) - 0.05, it.in + (k === "]" ? 1 : -1) / FPS)).toFixed(3); }, { quiet: true }); renderInspector(); seek(Math.max(it.t0, Math.min(S.t, it.t1 - 0.01))); }
    else if ((k === "Delete" || k === "Backspace") && S.sel && S.sel.kind === "sfx") { const r = reel(); const u = S.sel.uid; mutate(() => { r.sfx = (r.sfx || []).filter(e => e.uid !== u); S.sel = null; }); toast("효과음을 지웠어요 (Ctrl+Z 로 되돌리기)"); }
    else if ((k === "Delete" || k === "Backspace") && S.sel && S.sel.kind === "text") { const r = reel(); mutate(() => { r.texts = r.texts.filter(t => t.uid !== S.sel.uid); }); S.sel = null; renderInspector(); }
  });
  addEventListener("beforeunload", e => { if (S.pending) { saveNow(); e.preventDefault(); } });
}

async function loadFonts() {
  const css = Object.values(S.project.fonts).map(f => `@font-face{font-family:"${fontFamily(f)}";src:url("/media/fonts/${f}")}`).join("\n");
  const st = document.createElement("style"); st.textContent = css; document.head.appendChild(st);
  await Promise.all(Object.values(S.project.fonts).map(f => document.fonts.load(`40px "${fontFamily(f)}"`).catch(() => {})));
}

(async function init() {
  const p = await (await fetch("/api/project")).json(); S.project = p.project; S.mtime = p.mtime;
  S.sources = await (await fetch("/api/sources")).json();
  S.beats = await (await fetch("/api/beats")).json();
  for (const r of S.project.reels) if (!r.refCuts) r.refCuts = r.shots.map(s => s.t0).slice(1);
  await loadFonts();
  bindUI(); setSave("ok", "자동 저장 켜짐");
  switchReel(0);
  requestAnimationFrame(tick);
  setInterval(pollExternal, 2000);
  setInterval(async () => { S.sources = await (await fetch("/api/sources")).json(); }, 20000);
})();
