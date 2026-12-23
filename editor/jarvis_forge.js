// 자비스 '슈트 제작실' 전체 화면(3D): 내보내기 진행을 아이언맨 홀로그램 공방처럼 보여 준다.
// - 가운데: 입체 아이언맨 얼굴(조각 15개가 진행률만큼 차례로 금색·빨강으로 켜짐, 나머지는 파란 홀로그램 선)
//   + 깊이가 다른 3D 링 여러 겹(눕혀져 각자 회전), 릴스마다 한 칸인 진행 칸 링
// - 왼쪽: 이번 묶음의 슈트 목록(작은 투구 아이콘·상태) / 오른쪽: 완료 예정·진행 그래프·속도·제작 중 목록·최근 완성
// - 배경: 원근 바닥 격자(지평선), 화면 쪽으로 날아오는 별빛, 가운데서 퍼지는 육각 물결, 비네트, 가끔 글리치 띠
// - 릴스 하나 완성: 화면 흔들림 + 빛줄기 + 충격파 + "MKxx ONLINE" 배너 / 묶음 전부 완성: "ALL SUITS ONLINE" 피날레
// - 마우스를 움직이면 장면 전체가 살짝 기운다(시차). 숫자는 모두 실제 내보내기 값(jarvis_hud.js 가 1.5초마다 update).
(function () {
  const esc = s => String(s).replace(/[&<>]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));
  const hm = s => new Date(s * 1000).toTimeString().slice(0, 8);
  const span = s => s >= 3600 ? `${Math.floor(s / 3600)}시간 ${Math.round(s % 3600 / 60)}분` : s >= 60 ? `${Math.floor(s / 60)}분 ${Math.round(s % 60)}초` : `${Math.max(0, Math.round(s))}초`;
  const PX = (cx, r, a) => (cx + r * Math.cos(a)).toFixed(2), PY = (cy, r, a) => (cy + r * Math.sin(a)).toFixed(2);
  const P = (cx, cy, r, a) => `${PX(cx, r, a)} ${PY(cy, r, a)}`;
  const arcPath = (cx, cy, r0, r1, a0, a1) => { const lg = a1 - a0 > Math.PI ? 1 : 0; return `M${P(cx, cy, r1, a0)} A${r1} ${r1} 0 ${lg} 1 ${P(cx, cy, r1, a1)} L${P(cx, cy, r0, a1)} A${r0} ${r0} 0 ${lg} 0 ${P(cx, cy, r0, a0)} Z`; };

  // ---- 얼굴 조각(viewBox 200x240). 위에서 아래로 켜지는 순서. red(외피) / gold(얼굴판) ----
  const PIECES = [
    ["red", "M100 6C55 6 26 36 24 84c-2 36 4 76 16 102l22 36 38 14 38-14 22-36c12-26 18-66 16-102C174 36 145 6 100 6z"],
    ["red", "M70 14Q100 4 130 14L124 34Q100 28 76 34Z"],
    ["gold", "M72 40L100 34 128 40 124 62 100 58 76 62Z"],
    ["red", "M23 108a8 11 0 1 0 16 0a8 11 0 1 0 -16 0"],
    ["red", "M161 108a8 11 0 1 0 16 0a8 11 0 1 0 -16 0"],
    ["gold", "M52 74L76 66 94 72 92 86 58 92Z"],
    ["gold", "M148 74L124 66 106 72 108 86 142 92Z"],
    ["gold", "M95 86h10l-1 62h-8z"],
    ["gold", "M52 118L62 114 92 120 88 160 66 168 56 150Z"],
    ["gold", "M148 118L138 114 108 120 112 160 134 168 144 150Z"],
    ["red", "M38 148h16l12 20 6 28-10 20-16-24z"],
    ["red", "M162 148h-16l-12 20-6 28 10 20 16-24z"],
    ["gold", "M74 170l16-7h20l16 7-8 26H82z"],
    ["gold", "M82 200h36l-6 16-12 6-12-6z"],
    ["gold", "M100 30c-30 0-48 18-50 48v34l8 38 12 38 14 18h32l14-18 12-38 8-38V78c-2-30-20-48-50-48z"],
  ];
  const DETAIL = "M86 186h28M90 192h20M60 132l22 6M140 132l-22 6M100 58v26M30 92l18 4M170 92l-18 4";
  const EYES = "M60 98l32 10v8l-30-4zM140 98l-32 10v8l30-4z";
  const helmSVG = (cls, lay) => `<svg class="helm ${cls}" viewBox="0 0 200 240" style="--z:${lay}">
      ${PIECES.map((p, i) => `<path class="pc ${p[0]}" data-i="${i}" d="${p[1]}"/>`).join("")}
      ${cls === "front" ? `<g class="shine">${PIECES.slice(0, 14).map((p, i) => `<path class="sh" data-i="${i}" d="${p[1]}"/>`).join("")}</g>` : ""}
      <path class="det" d="${DETAIL}"/><path class="eye" d="${EYES}"/></svg>`;
  const DEFS = `<svg width="0" height="0" style="position:absolute"><defs>
    <linearGradient id="jvGold" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff1b8"/><stop offset=".35" stop-color="#ffd76a"/><stop offset=".7" stop-color="#c98f1d"/><stop offset="1" stop-color="#7a4f08"/></linearGradient>
    <linearGradient id="jvRed" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff8a8f"/><stop offset=".4" stop-color="#e2323a"/><stop offset="1" stop-color="#5a070d"/></linearGradient>
    <linearGradient id="jvShine" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="200" y2="240"><stop offset=".40" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".85"/><stop offset=".6" stop-color="#fff" stop-opacity="0"/>
      <animateTransform attributeName="gradientTransform" type="translate" values="-260 -300;260 300;260 300" keyTimes="0;.55;1" dur="3.6s" repeatCount="indefinite"/></linearGradient>
    <linearGradient id="jvGyro" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#5ce1ff" stop-opacity=".05"/><stop offset=".5" stop-color="#5ce1ff" stop-opacity=".9"/><stop offset="1" stop-color="#ffd76a" stop-opacity=".1"/></linearGradient>
    <filter id="jvGlowF" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="3.5" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs></svg>`;

  // ---- 링(가운데 300,300). 3D 로 눕힌 층마다 따로 ----
  const ticks = (r, n, maj) => Array.from({ length: n }, (_, i) => { const a = i / n * Math.PI * 2, L = i % maj === 0 ? 16 : 7; return `<line x1="${PX(300, r, a)}" y1="${PY(300, r, a)}" x2="${PX(300, r - L, a)}" y2="${PY(300, r - L, a)}" class="${i % maj === 0 ? "maj" : ""}"/>`; }).join("");
  const RING_TXT = "J.A.R.V.I.S. ◆ MARK FABRICATION PROTOCOL ◆ SUIT ASSEMBLY ◆ RENDER CORE ONLINE ◆ ";
  const LAYERS = `
    <div class="lay L1"><svg viewBox="0 0 600 600"><g class="tk">${ticks(296, 144, 12)}</g><circle class="thin" cx="300" cy="300" r="276"/></svg></div>
    <div class="lay L2"><svg viewBox="0 0 600 600"><defs><path id="jvfT" d="M300 300 m-262 0 a262 262 0 1 1 524 0 a262 262 0 1 1 -524 0"/></defs>
      <text class="rt"><textPath href="#jvfT">${RING_TXT.repeat(2)}</textPath></text></svg></div>
    <div class="lay L3"><svg viewBox="0 0 600 600"><circle class="trk" cx="300" cy="300" r="240"/><circle class="arc" cx="300" cy="300" r="240" filter="url(#jvGlowF)"/><circle class="head" cx="300" cy="60" r="7" filter="url(#jvGlowF)"/><g class="suits"></g></svg></div>
    <div class="lay SEC"><svg viewBox="0 0 600 600"><g class="stk">${Array.from({ length: 60 }, (_, i) => { const a = i / 60 * Math.PI * 2 - Math.PI / 2, L = i % 5 === 0 ? 13 : 6; return `<line data-i="${i}" x1="${PX(300, 214, a)}" y1="${PY(300, 214, a)}" x2="${PX(300, 214 - L, a)}" y2="${PY(300, 214 - L, a)}" class="${i % 5 === 0 ? "maj" : ""}"/>`; }).join("")}</g>
      <circle class="strk" cx="300" cy="300" r="224"/><circle class="sarc" cx="300" cy="300" r="224" filter="url(#jvGlowF)"/><circle class="shead" cx="300" cy="76" r="6" filter="url(#jvGlowF)"/>
      <text class="snum" x="300" y="104">00</text><circle class="sring" cx="300" cy="300" r="224"/></svg></div>
    <div class="lay L4"><svg viewBox="0 0 600 600"><g class="brk"><path d="M300 92v-22M300 508v22M92 300h-22M508 300h22"/></g></svg></div>
    <div class="gyro g1"><svg viewBox="0 0 600 600"><circle class="gy" cx="300" cy="300" r="205"/><circle class="gd" cx="505" cy="300" r="6"/><circle class="gd s" cx="95" cy="300" r="3.6"/></svg></div><div class="gyro g2"><svg viewBox="0 0 600 600"><circle class="gy" cx="300" cy="300" r="190"/><circle class="gd" cx="490" cy="300" r="5"/><circle class="gd s" cx="110" cy="300" r="3.0"/></svg></div><div class="gyro g3"><svg viewBox="0 0 600 600"><circle class="gy" cx="300" cy="300" r="175"/><circle class="gd" cx="475" cy="300" r="4"/><circle class="gd s" cx="125" cy="300" r="2.4"/></svg></div>`;

  const el = document.createElement("div"); el.id = "jvForgeFull";
  el.innerHTML = `${DEFS}<canvas class="bgc"></canvas><div class="vig"></div><div class="scanlines"></div><div class="glitch"></div>
    <svg class="links"></svg>
    <div class="top"><span class="logo">◈ J.A.R.V.I.S.</span><span class="ttl" data-t="MARK FABRICATION PROTOCOL">MARK FABRICATION PROTOCOL</span><span class="clk"></span></div>
    <div class="sbar"></div><div class="sweep"></div>
    <div class="stage">
      <div class="col colL">
        <div class="pnl armory"><div class="cap">ARMORY <span class="k">· 전체 릴스</span></div><div class="arN"><b>--</b><span></span></div><canvas class="ac"></canvas></div>
        <div class="pnl gauges"><div class="cap">SYSTEMS <span class="k">· 상태</span></div><div class="gg"></div></div>
        <div class="pnl roster"><div class="cap">SUIT ROSTER <span class="k">· 이번 묶음</span></div><div class="rl"></div></div></div>
      <div class="reactor"><div class="tilt">${LAYERS}
          <div class="core"></div>
          <div class="helm3d">${Array.from({ length: 9 }, (_, i) => helmSVG("h" + i, i)).join("")}${helmSVG("front", 9)}<div class="hscan"></div></div>
        </div>
        <div class="pedestal"><div class="beam"></div><svg viewBox="0 0 600 160"><ellipse class="p0" cx="300" cy="80" rx="296" ry="70"/><ellipse class="p1" cx="300" cy="80" rx="250" ry="58"/><ellipse class="p2" cx="300" cy="80" rx="190" ry="44"/><ellipse class="p3" cx="300" cy="80" rx="120" ry="28"/>
          <g class="pt">${Array.from({ length: 48 }, (_, i) => { const a = i / 48 * Math.PI * 2; return `<line x1="${(300 + 268 * Math.cos(a)).toFixed(1)}" y1="${(80 + 63 * Math.sin(a)).toFixed(1)}" x2="${(300 + 282 * Math.cos(a)).toFixed(1)}" y2="${(80 + 66.5 * Math.sin(a)).toFixed(1)}"/>`; }).join("")}</g></svg></div>
        <div class="rays"></div>
        <div class="burst"><i></i><i></i><i></i></div>
        <div class="pctBox"><b class="pct">0%</b><span class="sub"></span><span class="pcs"></span></div></div>
      <div class="col colR">
        <div class="pnl hero"><div class="cap">ETA <span class="k">· 완료 예정</span></div><div class="eta">--:--:--</div><div class="left"></div><div class="bigbar"><i></i></div></div>
        <div class="pnl tele"><div class="cap">TELEMETRY <span class="k">· 진행 그래프</span></div><canvas class="tc"></canvas><div class="stats"></div></div>
        <div class="pnl jobs"><div class="cap">ACTIVE ASSEMBLY <span class="k">· 제작 중</span></div><div class="ls"></div></div>
        <div class="pnl done"><div class="cap">ONLINE <span class="k">· 최근 완성</span></div><div class="dn"></div></div>
      </div>
    </div>
    <canvas class="fx"></canvas>
    <div class="banner"><b></b><span></span></div>
    <div class="finale"><b>ALL SUITS ONLINE</b><span></span></div>
    <div class="tick"><span class="tl"></span></div><div class="mfx"><b></b><span>MINUTE MARK</span></div>
    ${[1, 2, 3, 4].map(i => `<div class="corner c${i}"><i></i><em>SEC-0${i}</em></div>`).join("")}
    <div class="x">클릭하거나 Esc 로 닫기</div>`;
  document.body.appendChild(el);
  const $ = s => el.querySelector(s), $$ = s => el.querySelectorAll(s);
  const fxc = $(".fx"), fctx = fxc.getContext("2d"), cv = $(".bgc"), ctx = cv.getContext("2d"), tc = $(".tc"), tctx = tc.getContext("2d"), ac = $(".ac"), actx = ac.getContext("2d");
  let ST = {}, TOTAL = 0, open = false, lastDone = null, lastIds = new Set(), log = [], Q = null, busy = false, pctNow = 0, litN = -1, hist = [], wasBusy = false, mx = 0, my = 0;

  function close() { open = false; el.classList.remove("on"); }
  el.onclick = close;
  document.addEventListener("keydown", e => { if (e.key === "Escape" && open) close(); });
  el.addEventListener("mousemove", e => { mx = e.clientX / innerWidth - 0.5; my = e.clientY / innerHeight - 0.5; });

  // ---- 배경: 원근 바닥 격자 + 날아오는 별 + 육각 물결 + 불꽃 ----
  let W = 0, H = 0, stars = [], parts = [], t0 = performance.now();
  function size() {
    W = cv.width = fxc.width = innerWidth; H = cv.height = fxc.height = innerHeight; lb.width = lf.width = Math.ceil(W / PIX); lb.height = lf.height = Math.ceil(H / PIX);
    stars = Array.from({ length: 260 }, () => ({ x: (Math.random() - 0.5) * 2, y: (Math.random() - 0.5) * 2, z: Math.random() }));
    const r = tc.getBoundingClientRect(); tc.width = r.width; tc.height = r.height; const r2 = ac.getBoundingClientRect(); ac.width = r2.width; ac.height = r2.height; links();
  }
  addEventListener("resize", () => open && size());
  function center() { const r = $(".reactor").getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.width / 2, r.width / 2]; }
  function spark(n, x, y, spd, col, g) {
    for (let i = 0; i < n; i++) { const a = Math.random() * Math.PI * 2, v = spd * (0.3 + Math.random()); parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 1, col: col || (Math.random() < 0.6 ? "255,181,71" : "255,77,94"), r: 1 + Math.random() * 2.4, g: g ?? 0.03 }); }
  }
  function frame(now) {
    if (!open) return; requestAnimationFrame(frame);
    const t = (now - t0) / 1000, sp = busy ? 1 : 0.35; ctx.clearRect(0, 0, W, H); fctx.clearRect(0, 0, W, H);
    secTick();
    const [cx, cy, R] = center();
    // 원근 바닥 격자(지평선은 화면 64%)
    const pr = $(".pedestal").getBoundingClientRect(), hz = (pr.height ? pr.top + pr.height * 0.5 : H * 0.64) + my * 30, vx = W / 2 - mx * 120;
    ctx.save(); ctx.beginPath(); ctx.rect(0, hz, W, H - hz); ctx.clip();
    const fg = ctx.createLinearGradient(0, hz, 0, H); fg.addColorStop(0, "rgba(255,77,94,0)"); fg.addColorStop(1, "rgba(255,77,94,0.10)"); ctx.fillStyle = fg; ctx.fillRect(0, hz, W, H - hz);
    ctx.lineWidth = 1;
    for (let i = -24; i <= 24; i++) { ctx.strokeStyle = `rgba(92,225,255,${0.05 + 0.1 * (1 - Math.abs(i) / 24)})`; ctx.beginPath(); ctx.moveTo(vx, hz); ctx.lineTo(vx + i * W * 0.18, H); ctx.stroke(); }
    const off = (t * (busy ? 1.1 : 0.35)) % 1;
    for (let k = 0; k < 18; k++) { const z = (k + off) / 18, y = hz + (H - hz) * z * z; ctx.strokeStyle = `rgba(255,181,71,${0.04 + 0.22 * z})`; ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
    ctx.restore();
    const hg = ctx.createLinearGradient(0, hz - 40, 0, hz + 6); hg.addColorStop(0, "rgba(255,181,71,0)"); hg.addColorStop(1, "rgba(255,181,71,0.28)"); ctx.fillStyle = hg; ctx.fillRect(0, hz - 40, W, 46);
    // 날아오는 별(3D)
    for (const s of stars) {
      s.z -= 0.004 * (busy ? 2.4 : 0.6); if (s.z <= 0.03) { s.z = 1; s.x = (Math.random() - 0.5) * 2; s.y = (Math.random() - 0.5) * 2; }
      const k = 0.6 / s.z, X = W / 2 + s.x * W * 0.5 * k - mx * 60 / s.z, Y = H * 0.45 + s.y * H * 0.5 * k - my * 40 / s.z;
      if (X < 0 || X > W || Y < 0 || Y > H) continue;
      const a = Math.min(1, (1 - s.z) * 1.3), k2 = 0.6 / (s.z + 0.03);
      ctx.strokeStyle = `rgba(191,246,255,${a * 0.8})`; ctx.lineWidth = (1 - s.z) * 2.2; ctx.beginPath(); ctx.moveTo(X, Y);
      ctx.lineTo(W / 2 + s.x * W * 0.5 * k2 - mx * 60 / s.z, H * 0.45 + s.y * H * 0.5 * k2 - my * 40 / s.z); ctx.stroke();
    }
    // 가운데서 퍼지는 육각 물결
    const hs = 30, hh = hs * Math.sqrt(3) / 2; ctx.lineWidth = 1;
    for (let y = -hh, row = 0; y < hz; y += hh, row++) for (let x = (row % 2) * hs * 0.75 - hs; x < W + hs; x += hs * 1.5) {
      const d = Math.hypot(x - cx, y - cy), wv = Math.sin(d / 46 - t * 2.4 * sp);
      const al = Math.max(0, wv) * 0.10 * Math.max(0, 1 - d / (W * 0.6)) + 0.018; if (al < 0.02) continue;
      ctx.strokeStyle = `rgba(92,225,255,${al})`; ctx.beginPath();
      for (let k = 0; k < 6; k++) { const a = k * Math.PI / 3, X = x + hs / 2 * Math.cos(a), Y = y + hs / 2 * Math.sin(a); k ? ctx.lineTo(X, Y) : ctx.moveTo(X, Y); } ctx.closePath(); ctx.stroke();
    }
    // 가운데 빛
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, R * 1.4); g.addColorStop(0, `rgba(92,225,255,${0.20 + 0.06 * Math.sin(t * 3)})`); g.addColorStop(0.5, "rgba(255,77,94,0.06)"); g.addColorStop(1, "rgba(0,0,0,0)"); ctx.fillStyle = g; ctx.fillRect(cx - R * 1.5, cy - R * 1.5, R * 3, R * 3);
    battle(t, cx, cy, R, hz, fctx);
    ctx.imageSmoothingEnabled = false; ctx.drawImage(lb, 0, 0, lb.width * PIX, lb.height * PIX); fctx.imageSmoothingEnabled = false; fctx.drawImage(lf, 0, 0, lf.width * PIX, lf.height * PIX);
    // 진행 원호 끝 불꽃 + 올라가는 재
    if (busy && Math.random() < 0.8) { const a = pctNow / 100 * Math.PI * 2 - Math.PI / 2, rr = R * 240 / 300; spark(2, cx + rr * Math.cos(a), cy + rr * Math.sin(a) * 0.93, 2.4); }
    if (Math.random() < (busy ? 0.8 : 0.3)) parts.push({ x: Math.random() * W, y: H + 5, vx: (Math.random() - 0.5) * 0.4, vy: -(0.6 + Math.random() * 1.4), life: 1, col: Math.random() < 0.5 ? "255,181,71" : "92,225,255", r: 0.8 + Math.random() * 1.6, slow: 1 });
    parts = parts.filter(p => p.life > 0);
    for (const p of parts) {
      p.x += p.vx; p.y += p.vy; if (!p.slow) { p.vx *= 0.97; p.vy = p.vy * 0.97 + p.g; }
      p.life -= p.slow ? 0.004 : 0.016;
      ctx.fillStyle = `rgba(${p.col},${Math.max(0, p.life)})`; ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
    }
    // 진행 끝 렌즈 플레어
    if (busy) {
      const a = pctNow / 100 * Math.PI * 2 - Math.PI / 2, rr = R * 240 / 300, fx = cx + rr * Math.cos(a), fy = cy + rr * Math.sin(a) * 0.93, fl = 0.85 + 0.15 * Math.sin(t * 9);
      const fg2 = ctx.createRadialGradient(fx, fy, 0, fx, fy, 60 * fl); fg2.addColorStop(0, "rgba(255,250,220,.95)"); fg2.addColorStop(0.2, "rgba(255,200,110,.45)"); fg2.addColorStop(1, "rgba(255,181,71,0)");
      ctx.fillStyle = fg2; ctx.fillRect(fx - 70, fy - 70, 140, 140);
      const sg = ctx.createLinearGradient(fx - 220, 0, fx + 220, 0); sg.addColorStop(0, "rgba(255,215,106,0)"); sg.addColorStop(0.5, `rgba(255,240,200,${0.7 * fl})`); sg.addColorStop(1, "rgba(255,215,106,0)");
      ctx.fillStyle = sg; ctx.fillRect(fx - 220, fy - 1.5, 440, 3);
      for (const [k, r0, c] of [[0.35, 9, "92,225,255"], [0.6, 16, "255,181,71"], [1.35, 22, "255,77,94"]]) { const gx = fx + (cx - fx) * k * 2, gy = fy + (cy - fy) * k * 2; ctx.fillStyle = `rgba(${c},.10)`; ctx.beginPath(); ctx.arc(gx, gy, r0, 0, Math.PI * 2); ctx.fill(); }
    }
    // 가끔 화면을 쓸고 지나가는 빛
    const sw = (t % 8) / 1.4; if (sw < 1) { const x = -W * 0.3 + sw * W * 1.6, gsw = ctx.createLinearGradient(x - 160, 0, x + 160, 0); gsw.addColorStop(0, "rgba(191,246,255,0)"); gsw.addColorStop(0.5, "rgba(191,246,255,.07)"); gsw.addColorStop(1, "rgba(191,246,255,0)"); ctx.save(); ctx.transform(1, 0, -0.35, 1, H * 0.2, 0); ctx.fillStyle = gsw; ctx.fillRect(x - 160, 0, 320, H); ctx.restore(); }
    if ((now | 0) % 2 === 0) { drawTele(t); drawArmory(t); }
    if (parts.length > 2200) parts.splice(0, parts.length - 2200);
    // 장면 기울기(마우스 시차) + 얼굴 천천히 돌기
    $(".tilt").style.transform = `rotateX(${10 - my * 16 + Math.sin(t * 0.23) * 4}deg) rotateY(${mx * 22 + Math.sin(t * 0.17) * 12}deg)`;
    $(".helm3d").style.transform = `translate(-50%,-52%) rotateY(${Math.sin(t * 0.45) * 34 + mx * 14}deg) rotateX(${-my * 10}deg)`;
    $(".stage").style.translate = `${-mx * 14}px ${-my * 10}px`;
    $(".clk").textContent = new Date().toTimeString().slice(0, 8);
    if (!busy) $(".eta").textContent = $(".clk").textContent;   // 대기 중: 큰 시계 = 현재 시각
    if (Math.random() < 0.004) { const gl = $(".glitch"); gl.style.top = Math.random() * 90 + "%"; gl.classList.remove("go"); void gl.offsetWidth; gl.classList.add("go"); }
  }

  // ---- 전투 v2: 아이언맨(비행 자세·금속 질감) vs 울트론 센트리, 뒤에 타노스 홀로그램 ----
  // 캐릭터는 미리 고해상도 그림(sprite)으로 그려 두고, 불꽃·빔·발광만 매 프레임 그린다.
  const mkc = (w, h, f) => { const c = document.createElement("canvas"); c.width = w * 2; c.height = h * 2; const g = c.getContext("2d"); g.scale(2, 2); f(g); return c; };
  const seg = (g, pts, w, col) => { g.strokeStyle = col; g.lineWidth = w; g.lineCap = "round"; g.lineJoin = "round"; g.beginPath(); pts.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.stroke(); };
  const poly2 = (g, pts, fill, edge, lw = 1.1) => { g.beginPath(); pts.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.closePath(); g.fillStyle = fill; g.fill(); if (edge) { g.strokeStyle = edge; g.lineWidth = lw; g.stroke(); } };
  // 갑옷 팔다리: 어두운 테두리 → 금속 본색 → 위쪽 하이라이트 → 관절 이음새
  function armor(g, pts, w, base, hi) {
    seg(g, pts, w + 2.4, "#2a0306"); seg(g, pts, w, base);
    g.save(); g.translate(-w * 0.18, -w * 0.22); seg(g, pts, w * 0.28, hi); g.restore();
    for (let i = 1; i < pts.length - 1; i++) { g.fillStyle = base; g.strokeStyle = "#2a0306"; g.lineWidth = 1.2; g.beginPath(); g.arc(pts[i][0], pts[i][1], w * 0.62, 0, 7); g.fill(); g.stroke();
      g.strokeStyle = "rgba(255,230,200,.5)"; g.lineWidth = 0.8; g.beginPath(); g.arc(pts[i][0], pts[i][1], w * 0.4, 3.6, 5.4); g.stroke(); }
  }
  // 아이언맨: 오른쪽을 보고 날며 오른팔을 뻗은 자세(단위 260x170). 기준점(몸통 가운데) = (150, 76)
  const IMJ = { hand: [236, 84], palmB: [124, 56], footF: [50, 106], footB: [52, 86], chest: [172, 74], head: [206, 58] };
  const IMS = mkc(260, 170, g => {
    const RED = g.createLinearGradient(0, 30, 0, 120); RED.addColorStop(0, "#ff7378"); RED.addColorStop(0.45, "#d8202b"); RED.addColorStop(1, "#5c0610");
    const RDK = g.createLinearGradient(0, 30, 0, 120); RDK.addColorStop(0, "#c3343c"); RDK.addColorStop(1, "#3a0309");
    const GOLD = g.createLinearGradient(0, 30, 0, 120); GOLD.addColorStop(0, "#fff3c4"); GOLD.addColorStop(0.5, "#f0b93a"); GOLD.addColorStop(1, "#8a5a0a");
    const HI = "rgba(255,225,215,.55)";
    // 뒤쪽 팔·다리(어둡게)
    armor(g, [[176, 62], [152, 50], [126, 55]], 9, RDK, "rgba(255,200,190,.25)");
    armor(g, [[130, 80], [94, 79], [58, 84]], 12, RDK, "rgba(255,200,190,.25)");
    seg(g, [[100, 79], [66, 83]], 6, "rgba(176,122,18,.8)");
    poly2(g, [[58, 78], [44, 82], [46, 92], [60, 91]], RDK, "#2a0306");
    // 몸통(가슴판·복근·허리)
    poly2(g, [[188, 56], [196, 72], [182, 92], [140, 98], [122, 88], [124, 72], [150, 60]], RED, "#2a0306", 1.4);
    poly2(g, [[160, 82], [176, 86], [168, 96], [146, 97]], GOLD, "#5a3a06");
    for (const [a, b] of [[[150, 86], [168, 88]], [[146, 92], [166, 93]]]) seg(g, [a, b], 0.9, "rgba(60,30,0,.7)");
    seg(g, [[186, 60], [160, 64], [134, 74]], 1.6, HI);
    poly2(g, [[126, 76], [140, 72], [146, 96], [128, 94]], RDK, "#2a0306");
    seg(g, [[184, 66], [170, 80], [158, 70]], 0.9, "rgba(40,0,4,.6)");
    // 앞쪽 다리(정강이 금색)
    armor(g, [[128, 90], [92, 97], [56, 104]], 13, RED, HI);
    seg(g, [[96, 97], [64, 103]], 7, GOLD); seg(g, [[94, 94], [66, 99]], 1.5, "rgba(255,250,220,.8)");
    poly2(g, [[56, 97], [40, 101], [42, 113], [58, 111]], RED, "#2a0306");
    // 아크 원자로 자리(어두운 테두리만, 빛은 매 프레임)
    g.fillStyle = "#14202a"; g.beginPath(); g.arc(172, 74, 7.5, 0, 7); g.fill(); g.strokeStyle = "#b9c4cc"; g.lineWidth = 1.6; g.stroke();
    // 앞쪽 팔(아래팔 금색) + 어깨 갑옷
    armor(g, [[182, 72], [208, 87], [233, 84]], 10, RED, HI);
    seg(g, [[212, 87], [230, 84]], 6, GOLD);
    g.fillStyle = RED; g.strokeStyle = "#2a0306"; g.lineWidth = 1.4; g.beginPath(); g.ellipse(182, 68, 12, 10, -0.5, 0, 7); g.fill(); g.stroke();
    seg(g, [[174, 63], [188, 61]], 1.4, HI); seg(g, [[173, 70], [190, 72]], 0.9, "rgba(40,0,4,.6)");
    // 헬멧: 빨간 외피 + 금색 얼굴판 + 각진 눈 + 입 선
    g.fillStyle = RED; g.strokeStyle = "#2a0306"; g.lineWidth = 1.4; g.beginPath(); g.ellipse(203, 56, 15, 14, -0.25, 0, 7); g.fill(); g.stroke();
    poly2(g, [[204, 44], [216, 48], [221, 58], [218, 68], [210, 73], [203, 71], [200, 60], [201, 50]], GOLD, "#5a3a06", 1.2);
    seg(g, [[203, 66], [216, 65]], 1, "rgba(60,30,0,.8)"); seg(g, [[208, 70], [217, 62]], 0.8, "rgba(60,30,0,.5)");
    seg(g, [[192, 46], [204, 43], [214, 46]], 1.4, HI);
    // 원자로 쪽에서 비치는 푸른 테두리 빛
    g.globalCompositeOperation = "source-atop"; const rim = g.createLinearGradient(260, 0, 120, 60); rim.addColorStop(0, "rgba(120,230,255,.35)"); rim.addColorStop(1, "rgba(120,230,255,0)"); g.fillStyle = rim; g.fillRect(0, 0, 260, 170);
  });
  // 울트론 센트리(정면, 단위 110x140). 기준점 (55, 70)
  const ULS = mkc(110, 140, g => {
    const SIL = g.createLinearGradient(20, 10, 90, 130); SIL.addColorStop(0, "#ffffff"); SIL.addColorStop(0.35, "#b8c3cf"); SIL.addColorStop(0.7, "#66717e"); SIL.addColorStop(1, "#262c33");
    const DK = "#15191e";
    armor(g, [[28, 64], [20, 86], [16, 106]], 7, SIL, "rgba(255,255,255,.6)"); armor(g, [[82, 64], [90, 86], [94, 106]], 7, SIL, "rgba(255,255,255,.4)");
    for (const x of [16, 94]) seg(g, [[x - 3, 106], [x, 114], [x + 3, 106]], 1.6, "#cfd6de");
    poly2(g, [[30, 60], [80, 60], [72, 100], [62, 120], [48, 120], [38, 100]], SIL, DK, 1.3);
    seg(g, [[55, 62], [55, 118]], 0.9, "rgba(20,24,30,.6)"); seg(g, [[38, 82], [72, 82]], 0.9, "rgba(20,24,30,.5)"); seg(g, [[42, 100], [68, 100]], 0.9, "rgba(20,24,30,.5)");
    for (const x of [26, 84]) { g.fillStyle = SIL; g.strokeStyle = DK; g.lineWidth = 1.2; g.beginPath(); g.ellipse(x, 62, 11, 8, x < 55 ? -0.4 : 0.4, 0, 7); g.fill(); g.stroke(); }
    g.fillStyle = "#2a0d10"; g.beginPath(); g.arc(55, 76, 6, 0, 7); g.fill();
    poly2(g, [[55, 8], [71, 15], [77, 33], [72, 48], [62, 56], [48, 56], [38, 48], [33, 33], [39, 15]], SIL, DK, 1.4);
    poly2(g, [[39, 30], [52, 34], [52, 40], [40, 37]], DK); poly2(g, [[71, 30], [58, 34], [58, 40], [70, 37]], DK);
    seg(g, [[55, 9], [55, 30]], 1, "rgba(20,24,30,.55)"); seg(g, [[36, 24], [52, 28]], 1.2, "rgba(20,24,30,.6)"); seg(g, [[74, 24], [58, 28]], 1.2, "rgba(20,24,30,.6)");
    poly2(g, [[45, 45], [65, 45], [62, 52], [48, 52]], DK);
    seg(g, [[40, 16], [36, 32], [40, 46]], 1.4, "rgba(255,255,255,.75)");
  });
  // 타노스 홀로그램 선화(단위 900x700). 아래 가운데가 기준
  const TIS = mkc(900, 700, g => {
    g.lineJoin = "round"; g.lineCap = "round";
    const P = (w, col, blur, d) => { g.strokeStyle = col; g.lineWidth = w; g.shadowColor = col; g.shadowBlur = blur; g.stroke(new Path2D(d)); };
    const PU = "rgba(200,140,255,.95)";
    P(3, PU, 14, "M450 110 C372 110 340 168 342 232 C344 296 362 338 394 368 L418 392 L482 392 L506 368 C538 338 556 296 558 232 C560 168 528 110 450 110 Z");
    P(2, PU, 8, "M380 200 Q418 182 446 204 M454 204 Q482 182 520 200 M402 252 Q420 262 440 250 M460 250 Q480 262 498 252 M448 210 L440 280 Q450 292 462 280");
    P(2, PU, 8, "M418 330 Q450 342 482 330 M424 346 L426 386 M438 350 L439 392 M450 352 L450 394 M462 350 L461 392 M476 346 L474 386");
    P(1.4, "rgba(200,140,255,.55)", 4, "M360 170 Q450 140 540 170 M352 230 Q356 300 400 350 M548 230 Q544 300 500 350");
    P(3, PU, 14, "M414 392 L404 430 L262 462 Q196 482 176 570 L166 700 M486 392 L496 430 L640 462 Q672 470 690 486");
    P(3, "rgba(255,210,110,.95)", 16, "M300 470 Q450 520 600 470 M250 480 Q210 520 214 600 M600 470 Q640 500 680 500");
    P(2, "rgba(255,210,110,.7)", 8, "M330 500 Q450 545 570 500 M450 520 L450 700");
    P(3, PU, 14, "M686 488 L756 296 M736 520 L812 318");
    g.fillStyle = "rgba(255,200,90,.16)"; g.fill(new Path2D("M738 170 L828 160 L852 230 L840 316 L760 326 L732 250 Z"));
    P(3.5, "rgba(255,210,110,1)", 18, "M738 170 L828 160 L852 230 L840 316 L760 326 L732 250 Z M748 196 L836 186 M744 222 L846 212");
    [["#4aa8ff", 760, 196], ["#ff3b3b", 786, 190], ["#9b5cff", 812, 186], ["#ffe14d", 836, 190], ["#3dff7a", 796, 262], ["#ff9a2e", 754, 236]]
      .forEach(([c, x, y]) => { g.shadowColor = c; g.shadowBlur = 22; g.fillStyle = c; g.beginPath(); g.arc(x, y, 8, 0, 7); g.fill(); g.fillStyle = "#fff"; g.beginPath(); g.arc(x - 2, y - 2, 2.5, 0, 7); g.fill(); });
    g.shadowColor = "#e9d2ff"; g.shadowBlur = 20; g.fillStyle = "rgba(240,225,255,.95)"; for (const x of [418, 482]) { g.beginPath(); g.ellipse(x, 226, 13, 4.5, 0, 0, 7); g.fill(); }
    g.shadowBlur = 0; g.globalCompositeOperation = "destination-out"; g.fillStyle = "rgba(0,0,0,.45)"; for (let y = 0; y < 700; y += 4) g.fillRect(0, y, 900, 1.5);
  });

  // ---- 픽셀화: 그림을 작은 격자로 줄이고 팔레트 색으로만 칠한 뒤 1칸 외곽선 ----
  function pixelize(src, w, h, pal, out, bake) {
    const s0 = document.createElement("canvas"); s0.width = src.width; s0.height = src.height; const g0 = s0.getContext("2d"); g0.drawImage(src, 0, 0); if (bake) { g0.save(); g0.scale(src.width / bake.w, src.height / bake.h); bake.f(g0); g0.restore(); }
    const c = document.createElement("canvas"); c.width = w; c.height = h; const g = c.getContext("2d"); g.imageSmoothingQuality = "high"; g.drawImage(s0, 0, 0, w, h);
    const im = g.getImageData(0, 0, w, h), d = im.data, P = pal.map(x => [parseInt(x.slice(1, 3), 16), parseInt(x.slice(3, 5), 16), parseInt(x.slice(5, 7), 16)]), O = [parseInt(out.slice(1, 3), 16), parseInt(out.slice(3, 5), 16), parseInt(out.slice(5, 7), 16)];
    const solid = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) {
      if (d[i * 4 + 3] < 110) { d[i * 4 + 3] = 0; continue; } solid[i] = 1;
      let b = P[0], bd = 1e9; for (const q of P) { const e = (q[0] - d[i * 4]) ** 2 * 0.3 + (q[1] - d[i * 4 + 1]) ** 2 * 0.59 + (q[2] - d[i * 4 + 2]) ** 2 * 0.11; if (e < bd) { bd = e; b = q; } }
      d[i * 4] = b[0]; d[i * 4 + 1] = b[1]; d[i * 4 + 2] = b[2]; d[i * 4 + 3] = 255;
    }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (solid[i]) continue;
      if ((x > 0 && solid[i - 1]) || (x < w - 1 && solid[i + 1]) || (y > 0 && solid[i - w]) || (y < h - 1 && solid[i + w])) { d[i * 4] = O[0]; d[i * 4 + 1] = O[1]; d[i * 4 + 2] = O[2]; d[i * 4 + 3] = 255; } }
    g.putImageData(im, 0, 0); return c;
  }
  const IMP = pixelize(IMS, 70, 46, ["#3a0408", "#6e0a14", "#b0141f", "#e02a35", "#ff7a80", "#8a5a0a", "#e8ad2c", "#ffe9a0", "#14202a", "#9aa7b2", "#bff6ff", "#ffffff"], "#140103",
    { w: 260, h: 170, f: g => { g.fillStyle = "#bff6ff"; g.beginPath(); g.arc(172, 74, 6, 0, 7); g.fill(); g.fillStyle = "#fff"; g.beginPath(); g.arc(172, 74, 3, 0, 7); g.fill(); g.strokeStyle = "#ffffff"; g.lineWidth = 3.5; g.beginPath(); g.moveTo(207, 55); g.lineTo(219, 57); g.stroke(); } });
  const ULP = pixelize(ULS, 30, 38, ["#15191e", "#39414b", "#69737f", "#a3adb9", "#dfe5ec", "#ffffff", "#6e0d0d", "#ff4a3a", "#ffb0a0"], "#0a0c0f",
    { w: 110, h: 140, f: g => { g.strokeStyle = "#ff4a3a"; g.lineWidth = 5; g.beginPath(); g.moveTo(40, 33); g.lineTo(52, 37); g.moveTo(70, 33); g.lineTo(58, 37); g.stroke(); g.lineWidth = 3; g.beginPath(); g.moveTo(46, 49); g.lineTo(64, 49); g.stroke(); g.fillStyle = "#ff4a3a"; g.beginPath(); g.arc(55, 76, 6, 0, 7); g.fill(); } });
  const PIX = 3, lb = document.createElement("canvas"), lf = document.createElement("canvas"), lbx = lb.getContext("2d"), lfx = lf.getContext("2d");

  const IM = { th: 0, cool: 0, face: 0, uni: 0, shield: 0, x: 0, y: 0, k: 1, z: 0, trail: [], fire: 0 };
  let drones = [], bolts = [], booms = [], beams = [], titan = { a: 0.3, dis: 0, back: 0 }, lastT = 0, kills = 0;
  const proj = (wx, wy, wz, cx, cy, R) => { const k = 0.72 + 0.38 * wz; return [cx + wx * R * k, cy + wy * R * k, k]; };
  const angLerp = (a, b, f) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * f;
  // 아이언맨 그리기: 진행/표적 방향으로 몸을 돌리고(왼쪽이면 뒤집음), 불꽃·원자로·손바닥 빛은 매번
  function drawIM(c, t, s, dim) {
    const flip = Math.cos(IM.face) < 0, rr = 0;
    c.save(); c.translate(IM.x, IM.y); c.rotate(flip ? -rr : rr); c.scale((flip ? -1 : 1) * s, s); c.translate(-150, -76); c.globalAlpha = dim;
    // 발·뒷손 추진 불꽃(뒤로)
    for (const [fx, fy, L0] of [[IMJ.footF[0], IMJ.footF[1] + 2, 46], [IMJ.footB[0], IMJ.footB[1], 40], [IMJ.palmB[0], IMJ.palmB[1], 18]]) {
      const L = L0 * (0.85 + 0.25 * Math.sin(t * 47 + fx)), gr = c.createLinearGradient(fx, 0, fx - L, 0); gr.addColorStop(0, "rgba(255,255,255,.95)"); gr.addColorStop(0.25, "rgba(150,235,255,.85)"); gr.addColorStop(1, "rgba(92,225,255,0)");
      c.fillStyle = gr; c.beginPath(); c.moveTo(fx + 2, fy - 5.5); c.quadraticCurveTo(fx - L * 0.5, fy - 3, fx - L, fy); c.quadraticCurveTo(fx - L * 0.5, fy + 3, fx + 2, fy + 5.5); c.fill();
    }
    c.imageSmoothingEnabled = false; c.drawImage(IMP, 0, 0, 260, 170);
    // 원자로·눈·손바닥 빛
    c.globalCompositeOperation = "lighter";
    const glow = (x, y, r, col) => { const g = c.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, "rgba(255,255,255,1)"); g.addColorStop(0.25, col); g.addColorStop(1, "rgba(0,0,0,0)"); c.fillStyle = g; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); };
    glow(IMJ.chest[0], IMJ.chest[1], 16 + (IM.uni > 0 ? 30 : 0) + Math.sin(t * 6) * 2, "rgba(120,230,255,.8)");
    c.strokeStyle = "rgba(220,250,255,.95)"; c.lineWidth = 2; c.beginPath(); c.moveTo(208, 55); c.lineTo(218, 57); c.stroke(); glow(214, 56, 7, "rgba(160,240,255,.7)");
    glow(IMJ.hand[0], IMJ.hand[1], 9 + IM.fire * 22, "rgba(150,235,255,.85)");
    if (IM.shield > 0) { c.strokeStyle = `rgba(92,225,255,${IM.shield * 0.8})`; c.lineWidth = 1.5; for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; c.beginPath(); for (let k = 0; k < 7; k++) { const b = k / 6 * Math.PI * 2; const x = 150 + Math.cos(a) * 70 + Math.cos(b) * 9, y = 76 + Math.sin(a) * 52 + Math.sin(b) * 9; k ? c.lineTo(x, y) : c.moveTo(x, y); } c.stroke(); } }
    c.restore();
    const m = new DOMMatrix().translate(IM.x, IM.y).rotate((flip ? -rr : rr) * 180 / Math.PI).scale((flip ? -1 : 1) * s, s).translate(-150, -76);
    const tp = p => { const q = m.transformPoint(new DOMPoint(p[0], p[1])); return [q.x, q.y]; };
    return { hand: tp(IMJ.hand), chest: tp(IMJ.chest), feet: [tp(IMJ.footF), tp(IMJ.footB)] };
  }
  function drawUltron(c, d, x, y, s, t) {
    c.save(); c.translate(x, y);  c.scale(s, s); c.translate(-55, -70); c.globalAlpha = d.dim;
    const L = 26 * (0.8 + 0.3 * Math.sin(t * 40 + d.ph)), gr = c.createLinearGradient(0, 118, 0, 118 + L); gr.addColorStop(0, "rgba(255,255,255,.95)"); gr.addColorStop(0.3, "rgba(255,90,70,.85)"); gr.addColorStop(1, "rgba(255,40,40,0)");
    c.fillStyle = gr; c.beginPath(); c.moveTo(48, 118); c.quadraticCurveTo(55, 118 + L, 55, 118 + L); c.lineTo(62, 118); c.fill();
    c.imageSmoothingEnabled = false; c.drawImage(ULP, 0, 0, 110, 140);
    c.globalCompositeOperation = "lighter";
    const eye = 0.75 + 0.25 * Math.sin(t * 5 + d.ph);
    c.shadowColor = "#ff2a2a"; c.shadowBlur = 12; c.strokeStyle = `rgba(255,${90 + 60 * eye},70,1)`; c.lineWidth = 3;
    c.beginPath(); c.moveTo(41, 33); c.lineTo(51, 36.5); c.moveTo(69, 33); c.lineTo(59, 36.5); c.stroke();
    c.lineWidth = 1.6; c.beginPath(); for (let i = 0; i < 5; i++) { c.moveTo(48 + i * 3.5, 47); c.lineTo(48 + i * 3.5, 51); } c.stroke();
    c.fillStyle = `rgba(255,80,60,${eye})`; c.beginPath(); c.arc(55, 76, 4, 0, 7); c.fill(); c.shadowBlur = 0;
    if (d.hit > 0) { c.globalAlpha = Math.min(1, d.hit * 8); c.imageSmoothingEnabled = false; c.drawImage(ULP, 0, 0, 110, 140); c.imageSmoothingEnabled = false; c.drawImage(ULP, 0, 0, 110, 140); }
    c.restore();
  }
  function boom(x, y, k, big) {
    const deb = Array.from({ length: big ? 16 : 9 }, () => { const a = Math.random() * 7, v = (big ? 5 : 3.5) * (0.4 + Math.random()); return { x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 1, r: Math.random() * 7, vr: (Math.random() - 0.5) * 0.5, L: 3 + Math.random() * 6 * k }; });
    const smoke = Array.from({ length: big ? 8 : 4 }, () => ({ x: x + (Math.random() - 0.5) * 20, y: y + (Math.random() - 0.5) * 20, r: 8 + Math.random() * 10, vx: (Math.random() - 0.5) * 0.6, vy: -0.3 - Math.random() * 0.5 }));
    booms.push({ x, y, k, life: 1, big, deb, smoke }); spark(big ? 90 : 34, x, y, big ? 8 : 5, Math.random() < 0.5 ? "255,190,90" : "255,120,70", 0.05);
  }
  function battle(t, cx, cy, R, hz, F0) {
    const ctx = lbx, F = lfx; for (const g of [lbx, lfx]) { g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, lb.width, lb.height); g.setTransform(1 / PIX, 0, 0, 1 / PIX, 0, 0); g.imageSmoothingEnabled = false; }
    const dt = Math.min(0.05, t - lastT || 0.016); lastT = t; const busyK = busy ? 1 : 0.55, sc = R / 300;
    // 뒤: 타노스 홀로그램(깜빡임)
    if (titan.dis > 0) { titan.dis -= dt; titan.a = Math.max(0, titan.a - dt * 0.09); for (let i = 0; i < 8; i++) parts.push({ x: W * 0.5 + (Math.random() - 0.5) * H * 0.8, y: hz - Math.random() * H * 0.7, vx: 1.2 + Math.random() * 2.4, vy: -Math.random() * 0.8, life: 1, col: Math.random() < 0.7 ? "190,130,255" : "255,210,110", r: 0.8 + Math.random() * 1.8, slow: 1 }); }
    else if (titan.back > 0) { titan.back -= dt; } else titan.a = Math.min(0.22, titan.a + dt * 0.03);
    if (titan.a > 0.01) { const th = H * 0.66, tw = th * 900 / 700, fl = Math.random() < 0.03 ? 0.4 : 1; ctx.save(); ctx.globalCompositeOperation = "lighter"; ctx.globalAlpha = titan.a * fl; ctx.drawImage(TIS, W * 0.5 - tw / 2 + Math.sin(t * 0.15) * 20, hz - th + 20, tw, th); ctx.restore(); }
    // 아이언맨 3D 비행 궤도
    IM.th += dt * (0.3 + 0.28 * busyK); const wx = Math.cos(IM.th) * 1.22, wz = Math.sin(IM.th), wy = -0.22 + Math.sin(IM.th * 2) * 0.16;
    const [ix, iy, ik] = proj(wx, wy, wz, cx, cy, R), vx = ix - IM.x, vy = iy - IM.y; IM.x = ix; IM.y = iy; IM.k = ik; IM.z = wz;
    // 드론
    const want = busy ? 7 : 4;
    if (drones.length < want && Math.random() < dt * 1.2) { const side = Math.random() < 0.5 ? -1 : 1; drones.push({ id: Math.random() * 99, wx: side * (2 + Math.random() * 0.4), wy: -0.8 + Math.random() * 0.8, wz: Math.random() * 2 - 1, hp: 3, hit: 0, cool: 1.5 + Math.random() * 2, ph: Math.random() * 6, dim: 1 }); }
    for (const d of drones) {
      const tx = wx + Math.cos(t * 0.6 + d.ph) * 0.85, ty = wy + Math.sin(t * 0.8 + d.ph) * 0.4 - 0.15, tz = Math.sin(t * 0.45 + d.ph) * 0.9;
      d.wx += (tx - d.wx) * dt * 0.45; d.wy += (ty - d.wy) * dt * 0.45; d.wz += (tz - d.wz) * dt * 0.45; d.hit -= dt;
      d.cool -= dt * busyK; if (d.cool <= 0) { d.cool = 1.8 + Math.random() * 2.5; const [dx, dy] = proj(d.wx, d.wy, d.wz, cx, cy, R); bolts.push({ x: dx, y: dy + 6, life: 0 }); }
    }
    let tgt = null, best = 1e9;
    for (const d of drones) { const [dx, dy] = proj(d.wx, d.wy, d.wz, cx, cy, R), dd = Math.hypot(dx - ix, dy - iy); d._x = dx; d._y = dy; if (dd < best) { best = dd; tgt = d; } }
    const want2 = tgt ? Math.atan2(tgt._y - iy, tgt._x - ix) : (Math.hypot(vx, vy) > 0.01 ? Math.atan2(vy, vx) : IM.face);
    IM.face = angLerp(IM.face, want2, Math.min(1, dt * 5)); IM.fire = Math.max(0, IM.fire - dt * 5);
    // 깊이 순서로 그리기(뒤 = 배경 캔버스, 앞 = 위 캔버스)
    let J = null;
    const ents = drones.map(d => ({ z: d.wz, d })).concat([{ z: wz, im: 1 }]).sort((a, b) => a.z - b.z);
    for (const e of ents) {
      const c = e.z < 0 ? ctx : F;
      if (e.im) {
        // 비행운
        if (J0) { IM.trail.push(J0.feet.map(p => p.slice())); if (IM.trail.length > 22) IM.trail.shift(); }
        for (const k of [0, 1]) { c.lineCap = "round"; for (let i = 1; i < IM.trail.length; i++) { const a = i / IM.trail.length; c.strokeStyle = `rgba(170,240,255,${a * 0.45})`; c.lineWidth = a * 3.2 * sc; c.beginPath(); c.moveTo(...IM.trail[i - 1][k]); c.lineTo(...IM.trail[i][k]); c.stroke(); } }
        J = drawIM(c, t, 0.82 * ik * sc, e.z < 0 ? 0.78 : 1); J0 = J;
      } else { const d = e.d; d.dim = d.wz < 0 ? 0.75 : 1; drawUltron(c, d, d._x, d._y, 0.66 * (0.72 + 0.38 * d.wz) * sc, t); }
    }
    // 리펄서 사격
    IM.cool -= dt * (0.8 + busyK);
    if (tgt && J && IM.cool <= 0 && Math.abs(Math.atan2(Math.sin(IM.face - want2), Math.cos(IM.face - want2))) < 0.35) {
      IM.cool = 0.5 + Math.random() * 0.45; IM.fire = 1; beams.push({ x0: J.hand[0], y0: J.hand[1], x1: tgt._x, y1: tgt._y, life: 0.18, ph: Math.random() * 9 });
      spark(10, tgt._x, tgt._y, 4, "191,246,255"); tgt.hit = 0.14;
      if (--tgt.hp <= 0) { boom(tgt._x, tgt._y, 1, false); drones = drones.filter(d => d !== tgt); kills++; if (kills % 5 === 0) addLog(`ULTRON SENTRY ×${kills} 격추`); }
    }
    // 유니빔(가슴)
    if (IM.uni > 0 && J) {
      IM.uni -= dt; const a = IM.face, x0 = J.chest[0], y0 = J.chest[1], x1 = x0 + Math.cos(a) * W * 1.5, y1 = y0 + Math.sin(a) * W * 1.5, wob = 0.75 + 0.25 * Math.sin(t * 60);
      F.save(); F.globalCompositeOperation = "lighter"; F.lineCap = "round";
      for (const [w, col] of [[60, "rgba(92,225,255,.12)"], [30, "rgba(92,225,255,.3)"], [14, "rgba(191,246,255,.8)"], [5, "#fff"]]) { F.strokeStyle = col; F.lineWidth = w * wob * sc; F.beginPath(); F.moveTo(x0, y0); F.lineTo(x1, y1); F.stroke(); }
      const g = F.createRadialGradient(x0, y0, 0, x0, y0, 70 * sc); g.addColorStop(0, "rgba(255,255,255,1)"); g.addColorStop(1, "rgba(92,225,255,0)"); F.fillStyle = g; F.beginPath(); F.arc(x0, y0, 70 * sc, 0, 7); F.fill(); F.restore();
      drones = drones.filter(d => { const u = (d._x - x0) * Math.cos(a) + (d._y - y0) * Math.sin(a), v = Math.abs(-(d._x - x0) * Math.sin(a) + (d._y - y0) * Math.cos(a)); if (u > 0 && v < 70 * sc) { boom(d._x, d._y, 1.2, true); kills++; return false; } return true; });
    }
    F.save(); F.globalCompositeOperation = "lighter"; F.lineCap = "round";
    beams = beams.filter(b => (b.life -= dt) > 0);
    for (const b of beams) { const f = b.life / 0.18; for (const [w, col] of [[16, `rgba(92,225,255,${0.18 * f})`], [7, `rgba(150,235,255,${0.6 * f})`], [2.4, `rgba(255,255,255,${f})`]]) { F.strokeStyle = col; F.lineWidth = w * sc; F.beginPath(); F.moveTo(b.x0, b.y0); F.quadraticCurveTo((b.x0 + b.x1) / 2 + Math.sin(b.ph + t * 40) * 4, (b.y0 + b.y1) / 2 + Math.cos(b.ph + t * 40) * 4, b.x1, b.y1); F.stroke(); }
      F.strokeStyle = `rgba(191,246,255,${f})`; F.lineWidth = 2; F.beginPath(); F.arc(b.x0, b.y0, (1 - f) * 26 * sc + 4, 0, 7); F.stroke(); }
    bolts = bolts.filter(b => (b.life += dt * 1.3) < 1);
    for (const b of bolts) { const tx = IM.x, ty = IM.y - 4, x = b.x + (tx - b.x) * b.life, y = b.y + (ty - b.y) * b.life, px = b.x + (tx - b.x) * Math.max(0, b.life - 0.12), py = b.y + (ty - b.y) * Math.max(0, b.life - 0.12);
      F.strokeStyle = "rgba(255,60,50,.5)"; F.lineWidth = 7 * sc; F.beginPath(); F.moveTo(px, py); F.lineTo(x, y); F.stroke(); F.strokeStyle = "#ffd0c8"; F.lineWidth = 2.2 * sc; F.beginPath(); F.moveTo(px, py); F.lineTo(x, y); F.stroke();
      if (b.life > 0.92) { IM.shield = 1; b.life = 1; spark(8, x, y, 3, "92,225,255"); } }
    IM.shield = Math.max(0, IM.shield - dt * 2.2);
    F.restore();
    // 폭발: 섬광 → 불덩이 → 충격파 고리 → 파편 → 연기
    booms = booms.filter(b => (b.life -= dt * (b.big ? 0.75 : 1.1)) > 0);
    for (const b of booms) {
      const p = 1 - b.life, R0 = (b.big ? 90 : 50) * b.k * sc;
      for (const s of b.smoke) { s.x += s.vx; s.y += s.vy; s.r += 0.35; F.fillStyle = `rgba(70,60,70,${0.22 * b.life})`; F.beginPath(); F.arc(s.x, s.y, s.r * sc, 0, 7); F.fill(); }
      F.save(); F.globalCompositeOperation = "lighter";
      if (p < 0.15) { F.fillStyle = `rgba(255,255,240,${1 - p / 0.15})`; F.beginPath(); F.arc(b.x, b.y, R0 * 0.9, 0, 7); F.fill(); }
      const fr = R0 * (0.3 + p * 0.8);   // 도트 폭발: 단계별 색 원(빨강 → 주황 → 노랑 → 흰색)
      for (const [k2, col] of [[1, "#c8281e"], [0.78, "#ff7a1e"], [0.55, "#ffc83c"], [0.3, "#fff6c8"]]) { if (b.life < 1 - k2 * 0.9) continue; F.fillStyle = col; F.globalAlpha = Math.min(1, b.life * 1.6); F.beginPath(); F.arc(b.x, b.y, fr * k2, 0, 7); F.fill(); }
      F.globalAlpha = 1;
      F.strokeStyle = `rgba(255,220,150,${b.life * 0.9})`; F.lineWidth = 3 * b.life + 0.5; F.beginPath(); F.ellipse(b.x, b.y, R0 * p * 2, R0 * p * 0.9, 0, 0, 7); F.stroke();
      F.restore();
      for (const d of b.deb) { d.x += d.vx; d.y += d.vy; d.vy += 0.12; d.r += d.vr; F.strokeStyle = `rgba(210,215,225,${b.life})`; F.lineWidth = 2; F.beginPath(); F.moveTo(d.x, d.y); F.lineTo(d.x + Math.cos(d.r) * d.L, d.y + Math.sin(d.r) * d.L); F.stroke();
        F.strokeStyle = `rgba(255,150,60,${b.life * 0.8})`; F.lineWidth = 1; F.beginPath(); F.moveTo(d.x, d.y); F.lineTo(d.x - d.vx * 3, d.y - d.vy * 3); F.stroke(); }
    }
  }
  let J0 = null;

  // ---- 패널과 링을 잇는 빛 선 ----
  function links() {
    const s = $(".links"); s.setAttribute("viewBox", `0 0 ${innerWidth} ${innerHeight}`);
    const [cx, cy, R] = center(); const out = [];
    $$(".col .pnl").forEach(p => {
      const r = p.getBoundingClientRect(); const right = r.left > cx; const px = right ? r.left : r.right, py = r.top + Math.min(40, r.height / 2);
      const a = Math.atan2(py - cy, px - cx), sx = cx + Math.cos(a) * R * 0.98, sy = cy + Math.sin(a) * R * 0.98, m = (sx + px) / 2;
      const d = `M${sx} ${sy} L${m} ${sy} L${m + (right ? 20 : -20)} ${py} L${px} ${py}`, id = "jvL" + out.length;
      out.push(`<path id="${id}" d="${d}"/><circle cx="${sx}" cy="${sy}" r="3.5"/><circle cx="${px}" cy="${py}" r="3.5"/>` +
        [0, 1].map(k => `<circle class="pl" r="2.6"><animateMotion dur="${2.2 + (out.length % 3) * 0.4}s" begin="${k * 1.1}s" repeatCount="indefinite"${right ? "" : ' keyPoints="1;0" keyTimes="0;1" calcMode="linear"'}><mpath href="#${id}"/></animateMotion></circle>`).join(""));
    });
    s.innerHTML = out.join("");
  }

  // ---- 진행 그래프 ----
  function drawTele(t = 0) {
    const w = tc.width, h = tc.height; if (!w) return; tctx.clearRect(0, 0, w, h);
    tctx.strokeStyle = "rgba(92,225,255,.12)"; tctx.lineWidth = 1;
    for (let i = 1; i < 4; i++) { tctx.beginPath(); tctx.moveTo(0, h * i / 4); tctx.lineTo(w, h * i / 4); tctx.stroke(); }
    if (!busy || hist.length < 2) {   // 대기 중: 오실로스코프 파형
      for (const [c, amp, f, ph, lw] of [["92,225,255", 0.28, 0.035, 2.2, 2], ["255,181,71", 0.16, 0.06, -3.1, 1.2], ["255,77,94", 0.1, 0.11, 4.3, 1]]) {
        tctx.beginPath(); for (let x = 0; x <= w; x += 3) { const y = h / 2 + Math.sin(x * f + t * ph) * h * amp * Math.sin(x / w * Math.PI); x ? tctx.lineTo(x, y) : tctx.moveTo(x, y); }
        tctx.strokeStyle = `rgba(${c},.85)`; tctx.lineWidth = lw; tctx.shadowColor = `rgb(${c})`; tctx.shadowBlur = 8; tctx.stroke(); }
      tctx.shadowBlur = 0; tctx.fillStyle = "#7fe6ff"; tctx.font = "11px Consolas"; tctx.fillText(busy ? "SAMPLING…" : "IDLE · SIGNAL STABLE", 8, 14); return;
    }
    const a = hist[0][0], b = Math.max(hist[hist.length - 1][0], a + 1);
    const X = t => (t - a) / (b - a) * (w - 8) + 4, Y = f => h - 4 - f * (h - 8);
    const gr = tctx.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, "rgba(255,181,71,.45)"); gr.addColorStop(1, "rgba(255,181,71,0)");
    tctx.beginPath(); tctx.moveTo(X(hist[0][0]), h); hist.forEach(([t, f]) => tctx.lineTo(X(t), Y(f))); tctx.lineTo(X(hist[hist.length - 1][0]), h); tctx.closePath(); tctx.fillStyle = gr; tctx.fill();
    tctx.beginPath(); hist.forEach(([t, f], i) => i ? tctx.lineTo(X(t), Y(f)) : tctx.moveTo(X(t), Y(f))); tctx.strokeStyle = "#ffd76a"; tctx.lineWidth = 2; tctx.shadowColor = "#ffb547"; tctx.shadowBlur = 8; tctx.stroke(); tctx.shadowBlur = 0;
    const [lt, lf] = hist[hist.length - 1]; tctx.fillStyle = "#fff6d6"; tctx.beginPath(); tctx.arc(X(lt), Y(lf), 3.5, 0, Math.PI * 2); tctx.fill();
  }

  // ---- 전체 릴스 칸(완성 = 금색, 제작 중 = 빨강 깜빡임) ----
  function drawArmory(t = 0) {
    const w = ac.width, h = ac.height; if (!w || !TOTAL) return; actx.clearRect(0, 0, w, h);
    const done = Math.min(TOTAL, (ST.outputs && ST.outputs.count) || 0), runN = (Q && Q.running && Q.running.length) || 0;
    const cols = Math.ceil(Math.sqrt(TOTAL * w / h)), rows = Math.ceil(TOTAL / cols), cw = w / cols, ch = h / rows, sz = Math.max(1.5, Math.min(cw, ch) - 1.6);
    for (let i = 0; i < TOTAL; i++) {
      const x = (i % cols) * cw, y = Math.floor(i / cols) * ch;
      if (i < done) { actx.fillStyle = "#ffd76a"; actx.shadowColor = "#ffb547"; actx.shadowBlur = 4; }
      else if (i < done + runN) { actx.fillStyle = `rgba(255,77,94,${0.55 + 0.45 * Math.sin(t * 6 + i)})`; actx.shadowColor = "#ff4d5e"; actx.shadowBlur = 6; }
      else { const wv = Math.max(0, Math.sin(i * 0.37 - t * 2.2)); actx.fillStyle = `rgba(92,225,255,${0.10 + 0.14 * wv})`; actx.shadowBlur = 0; }
      actx.fillRect(x, y, sz, sz);
    }
    actx.shadowBlur = 0;
  }
  const gauge = (v, lab, sub, cls) => { const C = 2 * Math.PI * 34, f = Math.max(0, Math.min(1, v)); return `<div class="g ${cls || ""}"><svg viewBox="0 0 90 90"><circle class="gt" cx="45" cy="45" r="34"/><circle class="gf" cx="45" cy="45" r="34" style="stroke-dasharray:${C * f} ${C}"/><circle class="go2" cx="45" cy="45" r="40"/></svg><b>${lab}</b><span>${sub}</span></div>`; };

  // ---- 초 게이지: 실제 시계의 초만큼 차고, 1분마다 터짐 ----
  let lastMin = null, lastSec = -1;
  const SC = 2 * Math.PI * 224;
  function secTick() {
    const d = new Date(), sf = (d.getSeconds() + d.getMilliseconds() / 1000) / 60, sec = d.getSeconds(), mn = d.getHours() * 60 + d.getMinutes();
    $(".sarc").style.strokeDasharray = `${SC * sf} ${SC}`;
    const a = sf * Math.PI * 2 - Math.PI / 2; $(".shead").setAttribute("cx", 300 + 224 * Math.cos(a)); $(".shead").setAttribute("cy", 300 + 224 * Math.sin(a));
    if (sec !== lastSec) { lastSec = sec; $(".snum").textContent = String(sec).padStart(2, "0"); $$(".stk line").forEach(l => l.classList.toggle("on", +l.dataset.i <= sec)); }
    if (lastMin !== null && mn !== lastMin) minuteFx(d);
    lastMin = mn;
  }
  function minuteFx(d) {
    const m = $(".mfx"); m.querySelector("b").textContent = d.toTimeString().slice(0, 5); replay(m); replay($(".SEC"));
    [$(".burst"), $(".rays")].forEach(replay); el.classList.remove("flash"); void el.offsetWidth; el.classList.add("flash"); shake();
    const [cx, cy, R] = center();
    for (let i = 0; i < 36; i++) { const a = i / 36 * Math.PI * 2; spark(10, cx + Math.cos(a) * R * 0.75, cy + Math.sin(a) * R * 0.75, 7, i % 2 ? "92,225,255" : "255,215,106"); }
    spark(160, cx, cy, 12, "255,246,214");
    for (let i = 0; i < 4; i++) setTimeout(() => spark(90, Math.random() * innerWidth, Math.random() * innerHeight * 0.6, 8, i % 2 ? "92,225,255" : "255,181,71", 0.06), 200 + i * 220);
    IM.uni = Math.max(IM.uni, 1.0); addLog(`MINUTE MARK · ${d.toTimeString().slice(0, 5)}`);
  }

  // ---- 사건 ----
  const replay = x => { x.classList.remove("go"); void x.offsetWidth; x.classList.add("go"); };
  function shake() { const s = $(".reactor"); s.classList.remove("shake"); void s.offsetWidth; s.classList.add("shake"); }
  function burst(mk, name) {
    const b = $(".banner"); b.querySelector("b").textContent = `MK${String(mk).padStart(2, "0")} ONLINE`; b.querySelector("span").textContent = name;
    [b, $(".burst"), $(".rays")].forEach(replay);
    el.classList.remove("flash"); void el.offsetWidth; el.classList.add("flash"); shake();
    IM.uni = 1.1; addLog(`UNIBEAM · ${mk}번째 완성`);
    const [cx, cy] = center(); spark(200, cx, cy, 10, "255,215,106"); spark(80, cx, cy, 7, "92,225,255");
  }
  function finale(n) {
    const f = $(".finale"); f.querySelector("span").textContent = `${n}벌 전부 완성 · ${new Date().toTimeString().slice(0, 8)}`;
    replay(f); shake(); titan.dis = 7; titan.back = 40; IM.uni = 1.6;
    drones.forEach((d, i) => setTimeout(() => { const [cx, cy, R] = center(), [x, y] = proj(d.wx, d.wy, d.wz, cx, cy, R); boom(x, y, 1, true); }, i * 180)); setTimeout(() => { drones = []; }, drones.length * 180 + 50);
    for (let i = 0; i < 6; i++) setTimeout(() => spark(140, Math.random() * innerWidth, Math.random() * innerHeight * 0.6, 8, i % 2 ? "255,215,106" : "255,77,94", 0.06), i * 260);
  }
  function addLog(s) { log.push(`${new Date().toTimeString().slice(0, 8)}  ${s}`); log = log.slice(-14); $(".tl").textContent = log.slice().reverse().join("      ◆      "); }

  const mini = st => `<svg viewBox="0 0 200 240" class="mh ${st}"><path d="${PIECES[0][1]}"/><path d="${PIECES[14][1]}"/><path class="e" d="${EYES}"/></svg>`;
  function update(q, run, now, st) {
    if (st) ST = st;
    Q = q = q || { running: [], done: 0, errors: 0, total: 0, recent: [], batch: [] }; run = run || [];
    busy = run.length > 0; el.classList.toggle("busy", busy);
    const pct = busy ? Math.round(q.frac * 1000) / 10 : (q.total ? 100 : 0); pctNow = pct;
    if (busy) { hist.push([now, q.frac]); if (q.batch_start) hist = hist.filter(h => h[0] >= q.batch_start - 2); if (hist.length > 400) hist.shift(); }
    el.classList.toggle("idle", !busy);
    $(".pct").textContent = busy ? pct.toFixed(1) + "%" : "STANDBY";
    $(".sub").textContent = busy ? `SUIT ${q.done + q.errors} / ${q.total} ONLINE` : "AWAITING EXPORT ORDERS";
    // 얼굴 조각 켜기
    const n = busy ? Math.floor(PIECES.length * pct / 100 + 1e-9) : 0;
    if (n !== litN) {
      $$(".helm.front .pc").forEach((p, i) => { const on = i < n; if (on && !p.classList.contains("on") && litN >= 0) { p.classList.add("pop"); setTimeout(() => p.classList.remove("pop"), 900); } p.classList.toggle("on", on); });
      $$(".helm:not(.front) .pc").forEach(p => p.classList.toggle("on", +p.dataset.i < n));
      $$(".helm.front .sh").forEach(p => p.classList.toggle("on", +p.dataset.i < n));
      litN = n;
    }
    $(".pcs").textContent = busy ? `ARMOR PLATING ${n} / ${PIECES.length}` : (q.total ? `마지막 묶음 ${q.done}/${q.total} 완성` + (q.last_end ? ` · ${hm(q.last_end)}` : "") : "SYSTEMS NOMINAL");
    // 진행 원호
    const C = 2 * Math.PI * 240; $(".arc").style.strokeDasharray = `${C * pct / 100} ${C}`;
    const a = pct / 100 * Math.PI * 2 - Math.PI / 2; $(".head").setAttribute("cx", 300 + 240 * Math.cos(a)); $(".head").setAttribute("cy", 300 + 240 * Math.sin(a));
    // 슈트마다 한 칸(진행만큼 채움)
    const B = q.batch && q.batch.length ? q.batch : run.map(r => ({ id: r.id, name: r.name, state: "running", progress: r.progress }));
    const N = Math.max(1, B.length), gap = Math.min(0.05, 0.6 / N);
    $(".suits").innerHTML = B.map((b, i) => {
      const a0 = i / N * Math.PI * 2 - Math.PI / 2 + gap, a1 = (i + 1) / N * Math.PI * 2 - Math.PI / 2 - gap, f = b.state === "done" ? 1 : (b.progress || 0) / 100;
      return `<path class="sb" d="${arcPath(300, 300, 214, 230, a0, a1)}"/>` + (f > 0 ? `<path class="sf ${b.state}" d="${arcPath(300, 300, 214, 230, a0, a0 + (a1 - a0) * Math.max(0.02, f))}"/>` : "");
    }).join("");
    // 왼쪽 슈트 목록
    $(".rl").innerHTML = B.length ? B.map((b, i) => `<div class="ri ${b.state}">${mini(b.state)}<div class="rt2"><div><b>MK${String(i + 1).padStart(2, "0")}</b> <span>${esc(b.id)} · ${esc(b.name)}</span></div>
      <div class="rb"><i style="width:${b.state === "done" ? 100 : b.progress || 0}%"></i></div></div><em>${b.state === "done" ? "ONLINE" : b.state === "error" ? "FAULT" : (b.progress || 0) + "%"}</em></div>`).join("")
      : `<div class="idle">이번 묶음이 아직 없습니다</div>`;
    // 오른쪽
    $(".eta").textContent = busy && q.eta ? hm(q.eta) : busy ? "계산 중" : new Date().toTimeString().slice(0, 8);
    $(".hero .cap").innerHTML = busy ? `ETA <span class="k">· 완료 예정</span>` : `NOW <span class="k">· 현재 시각</span>`;
    $(".left").innerHTML = busy && q.eta ? `약 <b>${span(q.eta - now)}</b> 남음` : busy ? "속도를 재는 중…" : `오늘 완성 <b>${q.today || 0}</b>개` + (q.last_end ? ` · 마지막 완성 ${hm(q.last_end)}` : "");
    $(".bigbar i").style.width = pct + "%";
    const elp = q.batch_start ? now - q.batch_start : 0, rate = elp > 20 ? (q.total * q.frac) / (elp / 60) : 0;
    $(".stats").innerHTML = [["ACTIVE", run.length, "제작 중"], ["ONLINE", `${q.done}/${q.total}`, "이번 묶음"], ["RATE", rate ? rate.toFixed(1) : "--", "벌 / 분"],
      ["AVG", q.avg ? span(q.avg) : "--", "한 벌 평균"], ["ELAPSED", q.batch_start ? span(elp) : "--", q.batch_start ? `${hm(q.batch_start)} 시작` : "시작 전"]]
      .map(([k, v, s]) => `<div class="st"><i>${k}</i><b>${v}</b><span>${s}</span></div>`).join("") + (q.errors ? `<div class="st er"><i>FAULT</i><b>${q.errors}</b><span>실패</span></div>` : "");
    const ord = run.slice().sort((x, y) => y.progress - x.progress);
    $(".ls").innerHTML = ord.length ? ord.slice(0, 4).map((r, i) => `<div class="it ${i === 0 ? "lead" : ""}"><span class="nm">${esc(r.id)} · ${esc(r.name)}</span><span class="pc2">${r.progress}%</span><span class="et">${r.eta ? hm(r.eta) : "--:--:--"}</span><div class="bar"><i style="width:${r.progress}%"></i></div></div>`).join("") + (ord.length > 4 ? `<div class="idle">+ ${ord.length - 4}벌 더</div>` : "")
      : `<div class="idle">대기 중 — 제작할 슈트가 없습니다</div>`;
    $(".dn").innerHTML = (q.recent || []).slice(0, 4).map(r => `<div class="d ${r.ok ? "" : "er"}"><span class="ok">${r.ok ? "✓" : "✕"}</span><span class="tm">${hm(r.ended)}</span><span class="nm">${esc(r.id)} · ${esc(r.name)}</span><span class="du">${span(r.dur)}</span></div>`).join("") || `<div class="idle">아직 없음</div>`;
    // 왼쪽 위: 전체 릴스·게이지, 위 정보 줄
    const outN = (ST.outputs && ST.outputs.count) || 0, bk = ST.backup || {};
    $(".arN b").textContent = TOTAL ? `${outN} / ${TOTAL}` : `${outN}`; $(".arN span").textContent = TOTAL ? `완성 ${(outN / TOTAL * 100).toFixed(1)}%` : "";
    $(".gg").innerHTML = gauge(busy ? q.frac : (q.total ? 1 : 0), busy ? `${Math.round(q.frac * 100)}%` : (q.total ? "100%" : "--"), "이번 묶음")
      + gauge(TOTAL ? outN / TOTAL : 0, TOTAL ? `${Math.round(outN / TOTAL * 100)}%` : "--", "전체 릴스")
      + gauge(bk.pending ? 0.35 : bk.ok ? 1 : 0, bk.pending ? "SYNC" : bk.ok ? "OK" : bk.ok === false ? "ERR" : "--", "GitHub 저장", bk.pending ? "spin" : bk.ok === false ? "bad" : "");
    $(".sbar").innerHTML = [["PROJECT", esc(document.title.replace(/\s*·.*$/, "") || "REELS")], ["REELS", TOTAL || "--"], ["OUTPUT", outN], ["RUNNING", run.length],
      ["GITHUB", bk.last ? `${bk.ok ? "SYNCED" : "ERROR"} ${hm(bk.last).slice(0, 5)}` : "--"], ["CORES", navigator.hardwareConcurrency || "--"]]
      .map(([k, v]) => `<span><i>${k}</i><b>${v}</b></span>`).join("");
    // 사건
    if (lastDone !== null && q.done + q.errors > lastDone) { const r = (q.recent || [])[0]; burst(q.done + q.errors, r ? `${r.id} · ${r.name}` : ""); if (r) addLog(`${r.ok ? "ONLINE" : "FAULT"} ${r.id} ${r.name} (${span(r.dur)})`); }
    run.forEach(r => { if (!lastIds.has(r.id)) addLog(`ASSEMBLY START ${r.id} ${r.name}`); });
    if (wasBusy && !busy && q.total) { setTimeout(() => finale(q.done), 900); addLog(`ALL SUITS ONLINE · ${q.done}/${q.total}`); }
    lastDone = q.done + q.errors; lastIds = new Set(run.map(r => r.id)); wasBusy = busy;
  }

  window.JVF = { _mfx: () => minuteFx(new Date()),
    open() {
      open = true; el.classList.add("on"); el.classList.remove("intro"); void el.offsetWidth; el.classList.add("intro"); litN = -1;
      size(); requestAnimationFrame(frame); setTimeout(links, 60); setTimeout(links, 1400);
      if (!TOTAL) fetch("/api/project").then(r => r.json()).then(p => { TOTAL = (p.reels || []).length; if (Q) update(Q, Q.running, Date.now() / 1000); }).catch(() => {});
      if (!log.length) addLog("J.A.R.V.I.S. 제작실 연결"); if (Q) update(Q, Q.running, Date.now() / 1000);
    },
    isOpen: () => open, update, burst, finale, _st: () => ({ drones: drones.length, kills }),
  };
})();
