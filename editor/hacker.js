// 해커 테마 계기판 — body.hacker 일 때만 움직인다. 숫자·글자는 모두 실제 편집 정보다(지어낸 숫자 없음).
// 가만히 있을 때도 화면이 살아 있게: 뒤에서 도는 일(받아쓰기·프록시·다운로드 로그), 서버 응답 시간, 대기 중 오실로스코프 스윕(장식, 숫자 없음).
// app.js 의 전역(P, reel, reelDur, tReel, playing, locate, clipStart, reelSubs, METER, AC, selClip)을 읽기만 한다.
(function () {
  const $ = s => document.querySelector(s);
  let G = "#00ff9c", G2 = "#00c97a", GD = "#0a3a26", AMB = "#ffb000", RED = "#ff3b5c", CY = "#22e6ff";
  const PAL = { hacker: ["#00ff9c", "#00c97a", "#0a3a26", "#ffb000", "#ff3b5c", "#22e6ff"], jarvis: ["#5ce1ff", "#3fa9d4", "#134a66", "#ffb547", "#ff4d5e", "#b8f3ff"] };
  const on = () => document.body.classList.contains("hacker");
  const safe = f => { try { return f(); } catch (e) { return undefined; } };
  const esc = s => String(s ?? "").replace(/[&<>]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));
  const tc = s => { s = Math.max(0, s); const m = Math.floor(s / 60); return String(m).padStart(2, "0") + ":" + (s % 60).toFixed(2).padStart(5, "0"); };
  let STATUS_C = {};
  const setPal = k => { [G, G2, GD, AMB, RED, CY] = PAL[k]; STATUS_C = { "초안": G2, "검토중": AMB, "완료": CY, "보류": "#555" }; };
  setPal("hacker");

  // ---- 화면 요소 ----
  const scan = document.createElement("div"); scan.id = "hxScan"; document.body.appendChild(scan);
  const header = $("header");
  const map = document.createElement("canvas"); map.id = "hxRain"; header.prepend(map);
  const sys = document.createElement("span"); sys.id = "hxSys";
  sys.innerHTML = `<span title="릴스 상태별 개수">REELS <b id="hxReels">--</b></span><span title="모든 릴스 길이 합">TOTAL <b id="hxTotal">--</b></span><span title="완성 폴더의 영상 수 / 지금 내보내는 릴스">EXPORT <b id="hxExp">--</b></span><span title="마지막 저장">SAVE <b id="hxSave">--</b></span><span title="편집기 서버 응답 시간(2초마다 확인)">LINK <b id="hxPing">--</b></span>`;
  const tg = document.createElement("button"); tg.id = "hxToggle"; tg.title = "해커 화면 켜기/끄기";
  header.insertBefore(sys, $("#saveState")); header.insertBefore(tg, $("#undoBtn"));

  const pv = $("#previewPane");
  const box = (id, ttl, h, extra, tip) => `<div class="hxBox ${extra || ""}" title="${tip || ""}"><div class="ttl"><span>${ttl}</span><i id="${id}V"></i></div>${h ? `<canvas id="${id}" width="200" height="${h}"></canvas>` : `<pre id="${id}"></pre>`}</div>`;
  const L = document.createElement("div"); L.className = "hxCol"; L.id = "hxL";
  L.innerHTML = box("hxHist", "RGB HISTOGRAM", 70, "", "영상 부분의 색 분포. 왼쪽=어두움, 오른쪽=밝음")
    + box("hxWave", "LUMA WAVEFORM", 70, "", "화면 가로 위치별 밝기. 위에 붙으면 날아감, 아래에 붙으면 뭉개짐")
    + box("hxInfo", "REEL STATUS", 0, "", "지금 릴스 · 재생 위치 · 컷 · 자막 · 화면 위치 · 색")
    + box("hxEdl", "EDL · 컷 목록", 0, "grow", "컷마다 원본 시각(IN→OUT) · 길이 · 자막 수. ▶ = 지금 컷");
  const R = document.createElement("div"); R.className = "hxCol"; R.id = "hxR";
  R.innerHTML = box("hxSpec", "SPECTRUM", 64, "", "재생 중인 소리의 주파수. 목소리는 왼쪽~가운데")
    + box("hxScope", "OSCILLOSCOPE", 48, "", "재생 중인 소리 파형")
    + box("hxVu", "LEVEL", 40, "", "재생 소리 크기(dB). 노란 선 = -10dB 근처가 알맞음, 빨강 = 너무 큼")
    + box("hxRhy", "CUT RHYTHM", 56, "", "컷 길이 막대(높을수록 긴 컷). 밝은 막대 = 지금 컷, 노랑 = 선택한 컷, 빨간 선 = 재생 위치")
    + box("hxJobs", "BACKGROUND JOBS", 0, "", "편집기 밖에서 도는 일(받아쓰기·프록시·다운로드·내보내기). 작업/logs 의 최근 로그")
    + box("hxLog", "EVENT LOG", 0, "grow", "편집기에서 실제로 일어난 일");
  pv.appendChild(L); pv.appendChild(R);
  const rx = document.createElement("div"); rx.id = "jvReactor"; rx.innerHTML = '<div class="r r1"></div><div class="r r2"></div><div class="r r3"></div><div class="r r4"></div><div class="r r5"></div>';
  pv.prepend(rx);   // 자비스 테마에서만 보이는 아크 리액터 고리(장식)

  // ---- 켜기/끄기 ----
  // 프로젝트 설정(config.theme)이 먼저, 없으면 이 브라우저에서 마지막으로 누른 값. 버튼으로 바꾼 것만 저장한다
  // (예전에는 처음 열 때 값을 저장해 버려서, 나중에 config.theme 을 바꿔도 반영되지 않았다)
  // 테마: plain(기본) → hacker(초록 터미널) → jarvis(파란 홀로그램 HUD) 순서로 버튼이 돌린다. jarvis 는 hacker 계기판 위에 겉모습만 바꾼다.
  const NEXT = { plain: "hacker", hacker: "jarvis", jarvis: "plain" }, LABEL = { plain: "□ 기본 화면", hacker: "■ HACKER", jarvis: "◉ JARVIS" };
  let theme = "plain";
  function setTheme(k, keep) {
    if (k === true) k = "hacker"; if (k === false || !NEXT[k]) k = "plain";
    theme = k; document.body.classList.toggle("hacker", k !== "plain"); document.body.classList.toggle("jarvis", k === "jarvis");
    setPal(k === "jarvis" ? "jarvis" : "hacker"); tg.textContent = LABEL[k]; tg.title = "화면 바꾸기: 기본 → 해커 → 자비스";
    if (keep) localStorage.setItem("reelsTheme", k);
  }
  tg.onclick = () => setTheme(NEXT[theme], true);
  // 기본은 아이언맨(자비스) 화면. 예전 프로젝트에 "hacker" 로 적혀 있어도 자비스로 연다(해커 화면은 자비스의 바탕)
  setTheme(localStorage.getItem("reelsTheme") || "jarvis");
  fetch("/api/config").then(r => r.json()).then(c => { const t = c.theme === "hacker" ? "jarvis" : c.theme; if (t) setTheme(t); }).catch(() => {});

  const off = document.createElement("canvas"); off.width = 90; off.height = 160; const og = off.getContext("2d", { willReadFrequently: true });
  const ctx = id => { const c = document.getElementById(id); return c && c.getContext("2d"); };
  const fbuf = new Uint8Array(1024), tbuf = new Uint8Array(2048);
  let logLines = [], lastSub = "", lastReel = "", lastClip = -1, lastSave = "", lastExp = null, lastPlay = false, lastSnap = "";
  const log = s => { logLines.push(`${new Date().toTimeString().slice(0, 8)} ${s}`); if (logLines.length > 80) logLines.shift(); };

  let ST = null;   // 서버 상태(내보내기 진행)
  let PING = null, JOBS = [], jobSeen = {};
  async function poll() {
    const t0 = performance.now();
    try { ST = await (await fetch("/api/status")).json(); PING = performance.now() - t0; } catch (e) { PING = -1; }
    setTimeout(poll, 2000);
  }
  poll();
  async function pollJobs() {
    try {
      JOBS = (await (await fetch("/api/jobs")).json()).jobs || [];
      JOBS.forEach(j => { const l = j.lines[j.lines.length - 1] || ""; if (j.age < 30 && jobSeen[j.name] !== l) { if (jobSeen[j.name] !== undefined && !/^\[download\]\s+\d/.test(l)) log(`${j.name} · ${l.slice(0, 60)}`); jobSeen[j.name] = l; } });
    } catch (e) {}
    setTimeout(pollJobs, 1500);
  }
  pollJobs();
  const SPIN = "⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏";
  function drawJobs(tick) {
    const el = $("#hxJobs"); if (!el) return;
    const act = JOBS.filter(j => j.age < 30);
    $("#hxJobsV").textContent = act.length ? `${act.length}개 실행 중` : "대기";
    if (!JOBS.length) { el.textContent = `${SPIN[Math.floor(tick / 6) % 10]} 뒤에서 도는 일 없음 · 대기 중`; return; }
    el.innerHTML = JOBS.slice(0, 4).map(j => {
      const live = j.age < 30, l = j.lines[j.lines.length - 1] || "", m = l.match(/(\d{1,3}(?:\.\d)?)%/);
      const pct = m ? Math.min(100, +m[1]) : null;
      const bar = pct === null ? "" : " [" + "█".repeat(Math.round(pct / 10)) + "░".repeat(10 - Math.round(pct / 10)) + `] ${pct.toFixed(0)}%`;
      const head = live ? `<span style="color:${G}">${SPIN[Math.floor(tick / 4) % 10]} ${esc(j.name)}</span>` : `<span style="color:#3a6">✓ ${esc(j.name)}</span> <span style="color:#355">${Math.round(j.age / 60)}분 전</span>`;
      return head + `<span style="color:${AMB}">${bar}</span>\n  ` + esc(l.slice(0, 46));
    }).join("\n");
  }

  // ---- 머리줄 바탕: 릴스 지도(막대 너비 = 길이, 색 = 상태, 흰 선 = 지금 릴스의 재생 위치) ----
  function drawMap() {
    const w = map.clientWidth, h = map.clientHeight; if (map.width !== w) { map.width = w; map.height = h; }
    const g = map.getContext("2d"); g.clearRect(0, 0, w, h);
    const rs = safe(() => P.reels) || []; if (!rs.length) return;
    const durs = rs.map(r => safe(() => reelDur(r)) || 0), tot = durs.reduce((a, b) => a + b, 0) || 1;
    const x0 = w * 0.30, W = w * 0.38; let x = x0; const cr = safe(() => reel());
    rs.forEach((r, i) => {
      const bw = Math.max(2, durs[i] / tot * W - 1), isCur = cr && r.id === cr.id;
      g.fillStyle = STATUS_C[r.status] || G2; g.globalAlpha = isCur ? 1 : .4;
      const bh = 6 + Math.min(1, durs[i] / 60) * (h - 14);
      g.fillRect(x, h - bh - 3, bw, bh);
      if (isCur) { g.fillStyle = "#fff"; const p = (safe(() => tReel) || 0) / (durs[i] || 1); g.fillRect(x + bw * Math.min(1, p), 2, 1, h - 4); }
      x += bw + 1;
    });
    g.globalAlpha = 1;
  }

  // ---- 화면 분석(영상 상자 부분만) ----
  function drawHist() {
    const cv = $("#cv"); if (!cv) return;
    og.drawImage(cv, 0, 0, 90, 160); let d; try { d = og.getImageData(0, 0, 90, 160).data; } catch (e) { return; }
    const S = safe(() => P.style) || { videoY: 656, videoH: 608 }; const y0 = Math.floor(S.videoY / 12), y1 = Math.min(160, Math.ceil((S.videoY + S.videoH) / 12));
    const hr = new Float32Array(64), hg = new Float32Array(64), hb = new Float32Array(64), wave = new Float32Array(90 * 32);
    let sum = 0, n = 0, hiN = 0, loN = 0;
    for (let y = y0; y < y1; y++) for (let x = 0; x < 90; x++) {
      const i = (y * 90 + x) * 4; hr[d[i] >> 2]++; hg[d[i + 1] >> 2]++; hb[d[i + 2] >> 2]++;
      const yv = d[i] * .2126 + d[i + 1] * .7152 + d[i + 2] * .0722; sum += yv; n++; wave[x * 32 + Math.min(31, yv >> 3)]++;
      if (yv > 250) hiN++; if (yv < 5) loN++;
    }
    if (!n) return;
    const g = ctx("hxHist"); const W = 200, H = 70; g.fillStyle = "#000"; g.fillRect(0, 0, W, H);
    g.strokeStyle = GD; for (let x = 0; x <= W; x += 50) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke(); }
    const mx = Math.max(...hr.slice(1, 63), ...hg.slice(1, 63), ...hb.slice(1, 63), 1);
    g.globalCompositeOperation = "lighter";
    [[hr, "rgba(255,59,92,.75)"], [hg, "rgba(0,255,156,.75)"], [hb, "rgba(34,230,255,.75)"]].forEach(([a, c]) => {
      g.fillStyle = c; g.beginPath(); g.moveTo(0, H); for (let i = 0; i < 64; i++) g.lineTo(i * W / 63, H - Math.min(1, a[i] / mx) * (H - 4)); g.lineTo(W, H); g.fill();
    });
    g.globalCompositeOperation = "source-over";
    const hi = hiN / n * 100, lo = loN / n * 100;
    $("#hxHistV").innerHTML = `밝기 ${(sum / n / 2.55).toFixed(0)}%` + (hi > 1 ? ` <span style="color:${RED}">날아감 ${hi.toFixed(1)}%</span>` : "") + (lo > 5 ? ` <span style="color:${AMB}">뭉개짐 ${lo.toFixed(0)}%</span>` : "");
    const w = ctx("hxWave"); w.fillStyle = "#000"; w.fillRect(0, 0, 200, 70);
    w.strokeStyle = GD; [2, 35, 68].forEach(y => { w.beginPath(); w.moveTo(0, y); w.lineTo(200, y); w.stroke(); });
    const rows = (y1 - y0) || 1;
    for (let x = 0; x < 90; x++) for (let b = 0; b < 32; b++) { const k = wave[x * 32 + b]; if (k) { w.globalAlpha = Math.min(1, k / rows * 6); w.fillStyle = G; w.fillRect(x * 200 / 90, 68 - b * 2.1, 2.3, 2.1); } }
    w.globalAlpha = 1; $("#hxWaveV").textContent = "0 ─ 100";
  }

  // ---- 소리(재생 중일 때만 실제 값) ----
  let peak = 0, dbAvg = -60;
  function drawAudio() {
    const M = safe(() => METER); const live = !!(M && safe(() => AC && AC.state === "running") && safe(() => playing));
    if (live) { M.getByteFrequencyData(fbuf); M.getByteTimeDomainData(tbuf); } else { fbuf.fill(0); tbuf.fill(128); }
    const s = ctx("hxSpec"), W = 200, H = 64; s.fillStyle = "rgba(0,0,0,.55)"; s.fillRect(0, 0, W, H);
    const bars = 40;
    for (let i = 0; i < bars; i++) {
      const a = Math.floor(Math.pow(i / bars, 2) * 380), b = Math.floor(Math.pow((i + 1) / bars, 2) * 380) + 1;
      let v = 0; for (let k = a; k < b; k++) v = Math.max(v, fbuf[k]); const h = v / 255 * (H - 2), x = i * W / bars;
      for (let y = 0; y < h; y += 3) { s.fillStyle = y > H * .75 ? RED : y > H * .5 ? AMB : G; s.fillRect(x + 1, H - y - 2, W / bars - 2, 2); }
    }
    if (!live) {   // 대기 중: 바닥 잡음처럼 낮게 일렁이는 막대(장식)
      const ph = performance.now() / 700;
      for (let i = 0; i < bars; i++) { const h = 2 + 3 * (1 + Math.sin(i * .7 + ph)) * (1 + Math.sin(i * .23 - ph * .6)) / 2; s.fillStyle = GD; s.fillRect(i * W / bars + 1, H - h - 2, W / bars - 2, h); }
    }
    $("#hxSpecV").textContent = live ? "재생 중" : "대기";
    const o = ctx("hxScope"); o.fillStyle = "rgba(0,0,0,.4)"; o.fillRect(0, 0, 200, 48);
    o.strokeStyle = GD; o.beginPath(); o.moveTo(0, 24); o.lineTo(200, 24); o.stroke();
    o.strokeStyle = CY; o.shadowColor = CY; o.shadowBlur = 5; o.beginPath();
    if (live) { for (let x = 0; x < 200; x++) { const v = (tbuf[x * 8] - 128) / 128; o[x ? "lineTo" : "moveTo"](x, 24 - v * 22); } }
    else {   // 대기 중: 느리게 흐르는 반송파 + 훑는 점(장식)
      const ph = performance.now() / 900;
      for (let x = 0; x < 200; x++) { const y = 24 + Math.sin(x / 11 + ph) * 3 * Math.sin(x / 63 + ph / 3) + Math.sin(x / 3.1 + ph * 4) * .6; o[x ? "lineTo" : "moveTo"](x, y); }
      o.stroke(); const sx = (performance.now() / 12) % 200; o.fillStyle = G; o.shadowColor = G; o.fillRect(sx, 24 + Math.sin(sx / 11 + ph) * 3 * Math.sin(sx / 63 + ph / 3) - 1.5, 3, 3);
    }
    o.stroke(); o.shadowBlur = 0;
    let rms = 0; for (let i = 0; i < 2048; i++) { const v = (tbuf[i] - 128) / 128; rms += v * v; } rms = Math.sqrt(rms / 2048);
    const db = rms > 1e-4 ? Math.max(-60, 20 * Math.log10(rms)) : -60; dbAvg = dbAvg * .92 + db * .08;
    const lv = (db + 60) / 60; peak = Math.max(lv, peak - .006);
    const v = ctx("hxVu"); v.fillStyle = "#000"; v.fillRect(0, 0, 200, 40);
    for (let x = 0; x < 200 * lv; x += 5) { v.fillStyle = x > 190 ? RED : x > 165 ? AMB : G; v.fillRect(x, 6, 4, 14); }
    v.fillStyle = "#fff"; v.fillRect(200 * peak - 2, 6, 2, 14);
    v.fillStyle = AMB; v.fillRect(200 * (50 / 60), 2, 1, 22);
    v.fillStyle = G2; v.font = "9px monospace"; ["-60", "-40", "-20", "0"].forEach((t, i) => v.fillText(t, i * 63, 36));
    $("#hxVuV").textContent = live ? `${db > -59 ? db.toFixed(1) : "-∞"} dB · 평균 ${dbAvg.toFixed(1)}` : "정지";
  }

  // ---- 컷 리듬 ----
  function drawRhythm() {
    const r = safe(() => reel()), g = ctx("hxRhy"); g.fillStyle = "#000"; g.fillRect(0, 0, 200, 56);
    if (!r || !r.clips.length) { $("#hxRhyV").textContent = ""; return; }
    const d = r.clips.map(c => c.out - c.in), tot = d.reduce((a, b) => a + b, 0), mx = Math.max(...d, 1);
    const t = safe(() => tReel) || 0, ci = (safe(() => locate(r, t)) || { i: -1 }).i, sel = safe(() => selClip);
    let x = 0;
    d.forEach((v, i) => {
      const bw = v / tot * 200, bh = v / mx * 44;
      g.fillStyle = i === ci ? G : i === sel ? AMB : GD; g.fillRect(x + .5, 50 - bh, Math.max(1, bw - 1), bh);
      x += bw;
    });
    g.fillStyle = RED; g.fillRect(t / tot * 200, 0, 1, 56);
    $("#hxRhyV").textContent = `${d.length}컷 · 평균 ${(tot / d.length).toFixed(1)}초 · 최장 ${mx.toFixed(1)}초`;
  }

  // ---- 글자 계기판 · 로그 ----
  function drawText() {
    const r = safe(() => reel()), t = safe(() => tReel) || 0;
    if (!r) return;
    const total = safe(() => reelDur(r)) || 0, Lc = safe(() => locate(r, t)) || { i: -1 }, subs = safe(() => reelSubs(r)) || [];
    const si = subs.findIndex(s => t >= s.t0 && t < s.t1), sub = subs[si], c = r.clips[Lc.i];
    const nextCut = c ? (safe(() => clipStart(r, Lc.i)) + (c.out - c.in) - t) : 0;
    const cps = sub && sub.ko ? sub.ko.replace(/\s/g, "").length / Math.max(.3, sub.t1 - sub.t0) : 0;
    const info = [
      `REEL  ${r.id}  ${r.status || ""}`,
      `POS   ${tc(t)} / ${tc(total)}  ${(t / (total || 1) * 100).toFixed(0)}%`,
      `CUT   ${Lc.i + 1}/${r.clips.length}  다음 컷까지 ${Math.max(0, nextCut).toFixed(1)}s`,
      `SRC   ${c ? tc(Lc.ts ?? c.in) : "--"}${c && c.gain ? "  gain " + c.gain + "dB" : ""}`,
      `SUB   ${si >= 0 ? si + 1 : "-"}/${subs.length}  ${sub ? (sub.t1 - sub.t0).toFixed(1) + "s · " + cps.toFixed(1) + "자/초" : "자막 없음"}`,
      `CROP  x${c ? (+c.x).toFixed(2) : "-"} y${c ? (+c.y).toFixed(2) : "-"} zoom ${c ? c.zoom : "-"}`,
      `LOOK  ${r.look ? (r.look.preset || "기본") + " EV" + (+r.look.exposure || 0).toFixed(2) + " C" + (+(r.look.contrast ?? 1)).toFixed(2) : "--"}`,
    ];
    if (window.EXPORT_FMT_TEXT) info.push(window.EXPORT_FMT_TEXT.replace(/^OUT\s+/, "OUT   "));
    $("#hxInfo").innerHTML = info.map(esc).join("\n") + (cps > 9 ? `\n<span style="color:${AMB}">⚠ 자막이 빨리 지나감</span>` : "");
    $("#hxInfoV").textContent = safe(() => playing) ? "▶ PLAY" : "■ STOP";
    const ed = $("#hxEdl"); const rows = Math.max(4, Math.floor((ed.parentElement.clientHeight - 16) / 12.5));
    const lines = r.clips.map((k, i) => `${i === Lc.i ? "▶" : " "}${String(i + 1).padStart(2)} ${tc(k.in)}→${tc(k.out)} ${(k.out - k.in).toFixed(1).padStart(4)}s ${(k.subs || []).length}자막`);
    const st = Math.max(0, Math.min(lines.length - rows, Lc.i - Math.floor(rows / 2)));
    ed.innerHTML = lines.slice(st, st + rows).map((s, j) => st + j === Lc.i ? `<span style="color:${G};background:${GD}">${esc(s)}</span>` : esc(s)).join("\n");
    $("#hxEdlV").textContent = `${r.clips.length}컷 ${total.toFixed(1)}s`;
    // 실제 일만 기록
    const pl = !!safe(() => playing);
    if (r.id !== lastReel) { log(`릴스 열기 ${r.id} · ${r.title || ""}`); lastReel = r.id; lastSnap = ""; }
    if (Lc.i !== lastClip) { if (Lc.i >= 0 && pl) log(`컷 ${Lc.i + 1} · 원본 ${tc(c.in)}`); lastClip = Lc.i; }
    if (sub && sub.ko !== lastSub) { if (pl) log(`자막 ${si + 1} · ${sub.ko}`); lastSub = sub.ko; }
    if (pl !== lastPlay) { log(pl ? `재생 ${tc(t)}` : `정지 ${tc(t)}`); lastPlay = pl; }
    const snap = JSON.stringify(r.clips.map(k => [k.in, k.out, k.x, k.y, k.zoom, (k.subs || []).map(s => s.ko + s.s).join()])) + JSON.stringify(r.look) + r.title;
    if (lastSnap && snap !== lastSnap) log(`편집 바뀜 · ${r.clips.length}컷 ${total.toFixed(1)}s`);
    lastSnap = snap;
    const sv = ($("#saveState") || {}).textContent || ""; if (sv !== lastSave) { if (/저장됨|불러옴|실패/.test(sv)) log(sv); lastSave = sv; }
    const lg = $("#hxLog"); const lr = Math.max(4, Math.floor((lg.parentElement.clientHeight - 16) / 12.5)); lg.innerHTML = logLines.slice(-(lr - 1)).map(esc).join("\n") + `\n<span class="hxCur">█</span>`;
  }

  // ---- 머리줄 숫자 ----
  function drawSys() {
    const rs = safe(() => P.reels) || [];
    const cnt = {}; rs.forEach(r => cnt[r.status] = (cnt[r.status] || 0) + 1);
    $("#hxReels").innerHTML = ["초안", "검토중", "완료", "보류"].filter(k => cnt[k]).map(k => `<span style="color:${STATUS_C[k]}">${k} ${cnt[k]}</span>`).join(" ") || "0";
    const tot = rs.reduce((a, r) => a + (safe(() => reelDur(r)) || 0), 0);
    $("#hxTotal").textContent = `${Math.floor(tot / 60)}분 ${Math.round(tot % 60)}초`;
    const o = ST && ST.outputs;
    if (o) {
      const hm = s => new Date(s * 1000).toTimeString().slice(0, 5);
      const q = ST.queue; if (q && q.running && q.running.length) { $("#hxExp").textContent = `${o.count}/${rs.length} · 제작 중 ${q.running.length} · 묶음 ${q.done}/${q.total}` + (q.eta ? ` · 완료 예정 ${hm(q.eta)}` : ""); } else
      $("#hxExp").textContent = `${o.count}/${rs.length}` + (o.running ? ` · ${o.running.name.slice(0, 16)} ${o.running.progress}%` + (o.running.eta ? ` · 완료 예정 ${hm(o.running.eta)}` : "") : (o.latest_time ? ` · 마지막 완료 ${hm(o.latest_time)}` : ""));
      const key = o.count + "|" + (o.running ? o.running.name : "");
      if (lastExp !== null && key !== lastExp) log(o.running ? `내보내는 중 · ${o.running.name}` : `완성 ${o.latest_time ? new Date(o.latest_time * 1000).toTimeString().slice(0, 8) : ""} · ${o.latest}`);
      lastExp = key;
    }
    const sv = ($("#saveState") || {}).textContent || ""; const m = sv.match(/\d+:\d+:\d+/); $("#hxSave").textContent = m ? m[0] : sv.slice(0, 8);
    $("#hxPing").innerHTML = PING === null ? "--" : PING < 0 ? `<span style="color:${RED}">끊김</span>` : `<span class="hxPulse">●</span> ${PING.toFixed(0)}ms`;
  }

  window.HX = { jobs: () => JOBS, level: () => dbAvg, playing: () => !!safe(() => playing) };   // jarvis_px.js(픽셀 친구들)가 읽는다
  log("편집기 연결");
  let tick = 0;
  function loop() {
    requestAnimationFrame(loop);
    if (!on()) return;
    tick++;
    safe(drawAudio);
    if (tick % 2 === 0) safe(drawRhythm);
    if (tick % 3 === 0) safe(drawHist);
    if (tick % 4 === 0) safe(drawMap);
    if (tick % 6 === 0) safe(drawText);
    if (tick % 20 === 0) safe(drawSys);
    if (tick % 4 === 0) safe(() => drawJobs(tick));
  }
  requestAnimationFrame(loop);
})();
