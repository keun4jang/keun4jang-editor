// 릴스 편집기 타임라인 (캡컷·프리미어 방식)
// - 트랙: 영상(클립) / 소리(파형) / 자막. 릴스는 클립을 이어 붙인 것이라 길이를 바꾸면 뒤 클립이 자동으로 당겨진다(리플).
// - 클립 양 끝 끌기 = 길이 조절(말 단어 경계·재생 위치에 붙음), 가운데 끌기 = 순서 바꾸기, 클릭 = 선택+이동
// - 자막 블록 양 끝 끌기 = 자막 바뀌는 시점 조절, 더블클릭 = 자막 탭에서 고치기
// - 단축키: S(또는 Ctrl+B) 자르기, Delete 삭제, Q 앞부분 잘라내기, W 뒷부분 잘라내기, +/- 확대·축소, Ctrl+휠 확대
// app.js 의 전역(P, cur, selClip, tReel, playing, reel, dur, clipStart, locate, seekReel, stop, changed, renderClips, renderSubs, autoSubs, T)을 쓴다.

const TL = { pps: 40, reelId: null, peaks: {}, snap: true };
const tl$ = s => document.querySelector(s);
const SNAP_PX = 7;

function loadPeaks(src) {
  if (TL.peaks[src] !== undefined) return;
  TL.peaks[src] = null;
  fetch("/media/peaks/" + encodeURIComponent(src) + ".bin?" + ((CFG.proxyTags || {})[src] || "")).then(r => r.ok ? r.arrayBuffer() : Promise.reject()).catch(() => { delete TL.peaks[src]; setTimeout(renderTimeline, 15000); return null; }).then(b => { if (b) { TL.peaks[src] = new Uint8Array(b); renderTimeline(); } });
}
function tlFit() {
  const r = reel(); if (!r) return;
  const w = tl$("#tlScroll").clientWidth - 30;
  TL.pps = Math.max(5, Math.min(400, w / Math.max(1, reelDur(r))));
  tl$("#tlZoom").value = Math.log(TL.pps);
}
function tlWidth(r) { return Math.max(tl$("#tlScroll").clientWidth, reelDur(r) * TL.pps + 200); }

// 단어 경계(받아쓰기) — 자르기 끝을 말 사이에 붙이기 위해
function wordEdges(src, a, b) {
  const segs = (T[src] || {}).segments || []; const out = [];
  for (const s of segs) { if (s.end < a || s.start > b) continue; for (const w of s.words || []) { out.push(w.s, w.e); } }
  return out;
}

function renderTimeline() {
  const r = reel(); const inner = tl$("#tlInner"); if (!inner) return;
  if (!r) { tl$("#trkV").innerHTML = tl$("#trkA").innerHTML = tl$("#trkS").innerHTML = tl$("#tlRuler").innerHTML = ""; return; }
  if (TL.reelId !== r.id) { TL.reelId = r.id; tlFit(); tl$("#tlScroll").scrollLeft = 0; }
  const W = tlWidth(r); inner.style.width = W + "px";
  // 눈금자
  const ruler = tl$("#tlRuler"); const steps = [0.5, 1, 2, 5, 10, 15, 30, 60];
  const step = steps.find(s => s * TL.pps >= 60) || 60; let h = "";
  for (let t = 0; t * TL.pps < W; t += step) h += `<div class="tick" style="left:${t * TL.pps}px">${t < 60 ? t + "s" : Math.floor(t / 60) + ":" + String(t % 60).padStart(2, "0")}</div>`;
  ruler.innerHTML = h;
  // 영상·소리 트랙
  const V = tl$("#trkV"), A = tl$("#trkA"), S = tl$("#trkS"); V.innerHTML = ""; A.innerHTML = ""; S.innerHTML = "";
  let acc = 0;
  r.clips.forEach((c, i) => {
    const x = acc * TL.pps, w = Math.max(2, dur(c) * TL.pps);
    const d = document.createElement("div");
    d.className = "tclip" + (" s" + Math.max(0, SRCS().indexOf(c.src)) % 4) + (i === selClip ? " sel" : ""); d.dataset.i = i;
    d.style.left = x + "px"; d.style.width = w + "px";
    const gb = c.gain ? `<i class="gainb">${c.gain > 0 ? "+" : ""}${c.gain}dB</i>` : "";
    d.innerHTML = `<div class="hl" data-e="in"></div><span><b>${i + 1}</b>${gb} ${esc(clipText(c).slice(0, 40))}</span><div class="hr" data-e="out"></div>`;
    d.title = `${i + 1}번 · ${c.src} ${fmtH(c.in)} · ${dur(c).toFixed(2)}초\n양 끝을 끌면 길이 조절, 가운데를 끌면 순서 바꾸기`;
    V.appendChild(d);
    // 파형
    const cvw = Math.min(8000, Math.round(w)); const cw = document.createElement("canvas");
    cw.width = cvw; cw.height = 40; cw.className = "twave" + (i === selClip ? " sel" : ""); cw.style.left = x + "px"; cw.style.width = w + "px";
    A.appendChild(cw); drawWave(cw, c);
    // 자막
    (c.subs || []).forEach((s, j) => {
      const a = Math.max(s.s, c.in), b = Math.min(s.e, c.out); if (b <= a) return;
      const sd = document.createElement("div"); sd.className = "tsub"; sd.dataset.i = i; sd.dataset.j = j;
      sd.style.left = (x + (a - c.in) * TL.pps) + "px"; sd.style.width = Math.max(2, (b - a) * TL.pps) + "px";
      sd.innerHTML = `<div class="hl" data-e="s"></div><span>${esc(String(s.ko || "").split("*").join(""))}</span><div class="hr" data-e="e"></div>`;
      sd.title = (s.ko || "") + "\n" + (s.en || "") + "\n양 끝을 끌면 자막 바뀌는 시점 조절 · 더블클릭하면 고치기";
      S.appendChild(sd);
    });
    acc += dur(c);
  });
  tlPlayhead();
}
function drawWave(cw, c) {
  const pk = TL.peaks[c.src]; if (pk === undefined) loadPeaks(c.src); if (!pk) return;
  const g = cw.getContext("2d"), W = cw.width, H = cw.height; g.clearRect(0, 0, W, H);
  g.fillStyle = cw.classList.contains("sel") ? "#e8b730" : "#9a7a22";
  const spp = dur(c) / W; // 초/픽셀
  for (let x = 0; x < W; x++) {
    const a = Math.floor((c.in + x * spp) * 100), b = Math.max(a + 1, Math.floor((c.in + (x + 1) * spp) * 100));
    let m = 0; for (let k = a; k < b && k < pk.length; k++) if (pk[k] > m) m = pk[k];
    const hh = m / 255 * (H - 2); g.fillRect(x, (H - hh) / 2, 1, Math.max(1, hh));
  }
}
function tlPlayhead() {
  const ph = tl$("#tlHead"); if (!ph) return;
  const x = tReel * TL.pps; ph.style.left = x + "px";
  if (playing) { const sc = tl$("#tlScroll"); if (x < sc.scrollLeft || x > sc.scrollLeft + sc.clientWidth - 40) sc.scrollLeft = x - 40; }
  const r = reel(); tl$("#tlInfo").textContent = r ? `${fmt(tReel)} / ${fmt(reelDur(r))} · 클립 ${r.clips.length}개` : "";
}

// ---------- 마우스 ----------
function tlTimeAt(ev) { const rc = tl$("#tlInner").getBoundingClientRect(); return Math.max(0, (ev.clientX - rc.left) / TL.pps); }
function tlDrag(onMove, onUp) {
  const mm = e => onMove(e), mu = e => { window.removeEventListener("mousemove", mm); window.removeEventListener("mouseup", mu); onUp && onUp(e); };
  window.addEventListener("mousemove", mm); window.addEventListener("mouseup", mu);
}
function selectClip(i) { selClip = i; renderTimeline(); renderClips(); }

function tlMouseDown(e) {
  const r = reel(); if (!r || e.button !== 0) return;
  if (playing) stop();
  const clipEl = e.target.closest(".tclip"), subEl = e.target.closest(".tsub"), edge = e.target.dataset.e;
  // 1) 클립 끝 끌기 = 길이 조절
  if (clipEl && edge) {
    e.preventDefault(); const i = +clipEl.dataset.i, c = r.clips[i];
    const x0 = e.clientX, o = { in: c.in, out: c.out }, edges = wordEdges(c.src, c.in - 30, c.out + 30);
    selClip = i;
    tlDrag(ev => {
      const dt = (ev.clientX - x0) / TL.pps; const tol = SNAP_PX / TL.pps;
      if (edge === "in") {
        let v = Math.max(0, Math.min(o.in + dt, c.out - 0.15));
        if (TL.snap && !ev.altKey) { const n = edges.reduce((b, t) => Math.abs(t - v) < Math.abs(b - v) ? t : b, Infinity); if (Math.abs(n - v) < tol) v = Math.max(0, n - 0.04); }
        c.in = +v.toFixed(3); seekReel(clipStart(r, i) + 0.01);
      } else {
        let v = Math.max(c.in + 0.15, o.out + dt);
        if (TL.snap && !ev.altKey) { const n = edges.reduce((b, t) => Math.abs(t - v) < Math.abs(b - v) ? t : b, Infinity); if (Math.abs(n - v) < tol) v = n + 0.06; }
        c.out = +v.toFixed(3); seekReel(clipStart(r, i) + dur(c) - 0.04);
      }
      tl$("#tlInfo").textContent = `${i + 1}번 클립 ${dur(c).toFixed(2)}초 (${edge === "in" ? "시작" : "끝"} ${(edge === "in" ? c.in - o.in : c.out - o.out) >= 0 ? "+" : ""}${(edge === "in" ? c.in - o.in : c.out - o.out).toFixed(2)}초)`;
      renderTimeline();
    }, () => { if (c.in !== o.in || c.out !== o.out) { fillSubs(c); changed(false); renderClips(); renderSubs(); } });
    return;
  }
  // 2) 자막 끝 끌기 = 자막 바뀌는 시점
  if (subEl && edge) {
    e.preventDefault(); const i = +subEl.dataset.i, j = +subEl.dataset.j, c = r.clips[i], s = c.subs[j];
    const prev = c.subs[j - 1], next = c.subs[j + 1], x0 = e.clientX, o = { s: s.s, e: s.e };
    const linkP = prev && Math.abs(prev.e - s.s) < 0.02, linkN = next && Math.abs(next.s - s.e) < 0.02;
    tlDrag(ev => {
      const dt = (ev.clientX - x0) / TL.pps;
      if (edge === "s") { s.s = +Math.max(c.in, prev ? prev.s + 0.2 : c.in, Math.min(o.s + dt, s.e - 0.2)).toFixed(3); if (linkP) prev.e = s.s; seekReel(clipStart(r, i) + Math.max(0, s.s - c.in) + 0.01); }
      else { s.e = +Math.min(c.out, next ? next.e - 0.2 : c.out, Math.max(o.e + dt, s.s + 0.2)).toFixed(3); if (linkN) next.s = s.e; seekReel(clipStart(r, i) + Math.max(0, s.e - c.in) - 0.02); }
      renderTimeline();
    }, () => { changed(false); renderSubs(); });
    return;
  }
  if (subEl) { const i = +subEl.dataset.i, c = r.clips[i], s = c.subs[+subEl.dataset.j]; selClip = i; seekReel(clipStart(r, i) + Math.max(0, s.s - c.in) + 0.01); renderTimeline(); renderClips(); return; }
  // 3) 클립 가운데 끌기 = 순서 바꾸기 (조금만 움직이면 그냥 선택+이동)
  if (clipEl) {
    e.preventDefault(); const i = +clipEl.dataset.i; const x0 = e.clientX; let moving = false, target = i;
    const t0 = tlTimeAt(e); selClip = i; seekReel(t0); renderClips();
    const mark = tl$("#tlDrop");
    tlDrag(ev => {
      if (!moving && Math.abs(ev.clientX - x0) < 6) return; moving = true;
      clipEl.classList.add("moving"); clipEl.style.transform = `translateX(${ev.clientX - x0}px)`;
      const t = tlTimeAt(ev); let acc = 0; target = r.clips.length;
      for (let k = 0; k < r.clips.length; k++) { const d = dur(r.clips[k]); if (t < acc + d / 2) { target = k; break; } acc += d; }
      mark.style.display = "block"; mark.style.left = (target >= r.clips.length ? reelDur(r) : clipStart(r, target)) * TL.pps + "px";
    }, () => {
      mark.style.display = "none";
      if (!moving) { renderTimeline(); return; }
      let to = target > i ? target - 1 : target;
      if (to !== i) { const [c] = r.clips.splice(i, 1); r.clips.splice(to, 0, c); selClip = to; changed(false); renderClips(); renderSubs(); seekReel(clipStart(r, to) + 0.01); }
      renderTimeline();
    });
    return;
  }
  // 4) 빈 곳·눈금자 = 재생 위치 옮기기
  e.preventDefault(); seekReel(tlTimeAt(e));
  tlDrag(ev => seekReel(tlTimeAt(ev)), () => { selClip = locate(r, tReel).i; renderTimeline(); renderClips(); });
}
function tlDblClick(e) {
  const subEl = e.target.closest(".tsub"); if (!subEl) return;
  document.querySelector('.tabs button[data-tab="tabSubs"]').click();
  const row = document.querySelector(`#tabSubs .sub[data-i="${subEl.dataset.i}"][data-j="${subEl.dataset.j}"]`);
  if (row) { row.scrollIntoView({ block: "center" }); row.querySelector(".k").focus(); }
}
// 클립을 늘려서 자막이 없는 부분이 생기면 받아쓰기로 자막을 채운다(영어는 비어 있음)
function fillSubs(c) {
  const subs = (c.subs || []).filter(s => s.e > c.in && s.s < c.out).sort((a, b) => a.s - b.s);
  const add = [];
  const first = subs.length ? subs[0].s : c.out, last = subs.length ? Math.max(...subs.map(s => s.e)) : c.out;
  if (first - c.in > 0.4) add.push(...autoSubs({ src: c.src, in: c.in, out: first }));
  if (subs.length && c.out - last > 0.4) add.push(...autoSubs({ src: c.src, in: last, out: c.out }));
  if (add.length) { c.subs = c.subs.concat(add).sort((a, b) => a.s - b.s); }
}

// ---------- 편집 명령 ----------
// 재생 위치에서 영상·소리·자막을 한 번에 자른다. 걸쳐 있던 자막은 양쪽에 같은 글로 남는다(왼쪽은 자른 곳까지, 오른쪽은 자른 곳부터).
function splitClip(r, i, ts) {
  const c = r.clips[i], cut = +ts.toFixed(3), n = JSON.parse(JSON.stringify(c));
  n.in = cut; c.out = cut;
  c.subs = c.subs.filter(s => s.s < cut).map(s => Object.assign(s, { e: Math.min(s.e, cut) }));
  n.subs = n.subs.filter(s => s.e > cut).map(s => Object.assign(s, { s: Math.max(s.s, cut) }));
  r.clips.splice(i + 1, 0, n);
}
function tlCmd(cmd) {
  const r = reel(); if (!r || !r.clips.length) return; if (playing) stop();
  const L = locate(r, tReel); const i = cmd === "del" && selClip >= 0 ? selClip : L.i; const c = r.clips[i];
  if (cmd === "split") {
    if (L.ts <= c.in + 0.1 || L.ts >= c.out - 0.1) return;
    splitClip(r, i, L.ts); selClip = i + 1;
  }
  if (cmd === "del") { r.clips.splice(i, 1); selClip = Math.min(i, r.clips.length - 1); }
  if (cmd === "trimStart") { if (L.ts >= c.out - 0.1) return; c.in = +L.ts.toFixed(3); selClip = i; }
  if (cmd === "trimEnd") { if (L.ts <= c.in + 0.1) return; c.out = +L.ts.toFixed(3); selClip = i; }
  changed(false); renderClips(); renderSubs();
  seekReel(cmd === "trimEnd" || cmd === "del" ? Math.min(clipStart(r, Math.max(0, selClip)) , reelDur(r)) : (cmd === "trimStart" ? clipStart(r, i) : tReel));
}
function tlZoom(f, anchorX) {
  // 기준점: 마우스 위치(Ctrl+휠) 또는 재생바. 재생바가 화면 밖이면 화면 가운데로 데려온다.
  const sc = tl$("#tlScroll"); const phx = tReel * TL.pps - sc.scrollLeft;
  const ax = anchorX != null ? anchorX : (phx >= 0 && phx <= sc.clientWidth ? phx : sc.clientWidth / 2);
  const t = anchorX != null ? (sc.scrollLeft + ax) / TL.pps : tReel;
  TL.pps = Math.max(5, Math.min(400, TL.pps * f)); tl$("#tlZoom").value = Math.log(TL.pps);
  renderTimeline(); sc.scrollLeft = t * TL.pps - ax;
}

(function initTimeline() {
  const sc = tl$("#tlScroll");
  tl$("#tlInner").addEventListener("mousedown", tlMouseDown);
  tl$("#tlInner").addEventListener("dblclick", tlDblClick);
  sc.addEventListener("wheel", e => {
    if (e.ctrlKey) { e.preventDefault(); tlZoom(e.deltaY < 0 ? 1.15 : 1 / 1.15, e.clientX - sc.getBoundingClientRect().left); }
    else if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) { e.preventDefault(); sc.scrollLeft += e.deltaY; }
  }, { passive: false });
  tl$("#tlZoom").oninput = e => tlZoom(Math.exp(+e.target.value) / TL.pps);  // 재생바 기준
  tl$("#tlFit").onclick = () => { tlFit(); renderTimeline(); sc.scrollLeft = 0; };
  tl$("#tlZin").onclick = () => tlZoom(1.4); tl$("#tlZout").onclick = () => tlZoom(1 / 1.4);
  tl$("#tlSplit").onclick = () => tlCmd("split"); tl$("#tlDel").onclick = () => tlCmd("del");
  tl$("#tlTrimS").onclick = () => tlCmd("trimStart"); tl$("#tlTrimE").onclick = () => tlCmd("trimEnd");
  tl$("#tlSnap").onchange = e => { TL.snap = e.target.checked; };
  window.addEventListener("keydown", e => {
    if (e.target.matches("input, textarea, select")) return;
    const k = e.key.toLowerCase();
    if (((k === "x" || k === "s") && !e.ctrlKey) || (e.ctrlKey && k === "b")) { e.preventDefault(); tlCmd("split"); }
    else if (k === "delete" || k === "backspace") { e.preventDefault(); tlCmd("del"); }
    else if (k === "q" && !e.ctrlKey) tlCmd("trimStart");
    else if (k === "w" && !e.ctrlKey) tlCmd("trimEnd");
    else if (k === "=" || k === "+") tlZoom(1.4);
    else if (k === "-") tlZoom(1 / 1.4);
    else if (k === "home") { if (playing) stop(); seekReel(0); }
    else if (k === "end") { if (playing) stop(); const r = reel(); if (r) seekReel(reelDur(r)); }
  });
  window.addEventListener("resize", () => renderTimeline());
})();
