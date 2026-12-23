// 자비스 테마의 픽셀 슈트 군단(장식) — body.jarvis 일 때만.
// 캔버스를 미리보기 칸(#previewPane) 안, 영상(#cv)보다 뒤에 깐다 → 슈트들이 영상 앞을 가리지 않고 뒤로 지나간다(클릭도 통과).
// 한 번에 4벌이 날아다니고 20~30초마다 한 벌씩 화면 밖으로 나가고 다음 슈트가 들어온다(목록을 차례로 돈다). 머리 위에 MK 번호.
// 반응: 영상을 재생하면 앞장선 슈트가 영상 옆에 와서 소리에 맞춰 들썩이고, 뒤에서 일이 돌면(받아쓰기 등) 가끔 스캔 빛을 쏜다.
// 16x16 픽셀이라 영화 속 모든 마크를 구별해 그릴 수는 없어서, 색·모양이 뚜렷이 다른 대표 슈트를 골랐다(그 느낌만 살려 새로 그림).
(function () {
  const S = 4;   // 픽셀 1칸 = 4px
  // 기본 몸: O 테두리, M 주색, L 주색 어두운 면, A 보조색, F 얼굴판, E 눈, X 가슴 리액터
  const BASE = [
    "......OOOO......",
    ".....OMMMMO.....",
    "....OMFFFFMO....",
    "....OMEFFEMO....",
    "....OMFFFFMO....",
    ".....OMFFMO.....",
    "...OOOMMMMOOO...",
    "..OMMMMXXMMMMO..",
    "..OMAMMXXMMAMO..",
    "..OMOMLMMLMOMO..",
    "..OAO.OMMO.OAO..",
    ".....OMAAMO.....",
    ".....OMOOMO.....",
    ".....OMOOMO.....",
    ".....OAOOAO.....",
    ".....OOOOOO.....",
  ];
  const TRI = BASE.map((r, i) => i === 7 ? "..OMMMMXXMMMMO.." : i === 8 ? "..OMAMXXXXMAMO.." : i === 9 ? "..OMOMLMMLMOMO.." : r);   // 세모 리액터
  const BIGX = BASE.map((r, i) => i === 7 ? "..OMMMXXXXMMMO.." : i === 8 ? "..OMAMXXXXMAMO.." : r);                                // 큰 리액터
  const BOX = [   // 동굴에서 만든 투박한 첫 슈트
    ".....OOOOOO.....",
    "....OMMMMMMO....",
    "....OMEEEEMO....",
    "....OMMMMMMO....",
    "....OLMMMMLO....",
    "..OOOOMMMMOOOO..",
    ".OMMLMMXXMMLMMO.",
    ".OMMLMMXXMMLMMO.",
    ".OMOOMMMMMMOOMO.",
    ".OMO.OLMMLO.OMO.",
    ".OAO.OMMMMO.OAO.",
    "....OMMOOMMO....",
    "....OMMOOMMO....",
    "....OMMOOMMO....",
    "....OAAOOAAO....",
    "....OOOOOOOO....",
  ];
  const BUSTER = [   // 덩치 큰 헐크버스터(22x20)
    "........OOOOOO........",
    ".......OMMMMMMO.......",
    "......OMFFFFFFMO......",
    "......OMEEFFEEMO......",
    "......OMFFFFFFMO......",
    "...OOOOOMMMMMMOOOOO...",
    "..OMMMMMMMXXMMMMMMMMO.",
    ".OMMAAMMMXXXXMMMAAMMMO",
    ".OMMAAMMMXXXXMMMAAMMMO",
    ".OMMMMMLMMXXMMLMMMMMMO",
    ".OMMOOOLMMMMMMLOOOMMMO",
    "OAAAO..OMMMMMMO..OAAAO",
    "OAAAO..OMLMMLMO..OAAAO",
    "OOOOO..OMMOOMMO..OOOOO",
    "......OMMMOOMMMO......",
    "......OMMMOOMMMO......",
    "......OMMMOOMMMO......",
    "......OAAAOOAAAO......",
    "......OAAAOOAAAO......",
    "......OOOOOOOOOO......",
  ];
  const RED = "#c8202a", RED2 = "#8f141b", GOLD = "#e8b23a", GOLD2 = "#c99528", SIL = "#c9d1d8", SIL2 = "#97a2ab", BLU = "#9ff4ff";
  //            이름        몸      주색   어두운면  보조   얼굴판  눈      리액터
  const SUITS = [
    ["MK1",   BOX,    "#7f8284", "#5b5e61", "#6b6e70", "#7f8284", "#ffd98a", "#e9f6ff"],
    ["MK2",   BASE,   SIL,  SIL2, "#aab4bc", "#e3eaee", BLU, BLU],
    ["MK3",   BASE,   RED,  RED2, GOLD, GOLD, BLU, BLU],
    ["MK5",   BASE,   RED,  RED2, SIL,  SIL,  BLU, BLU],
    ["MK6",   TRI,    RED,  RED2, GOLD, GOLD, BLU, BLU],
    ["MK7",   BASE,   "#b3161f", "#7d0f15", GOLD, GOLD, BLU, BLU],
    ["MK16",  BASE,   "#2a2e35", "#16191d", "#454b55", "#3a4049", "#9be7ff", "#9be7ff"],   // 스텔스(검정)
    ["MK17",  BIGX,   RED,  RED2, GOLD, GOLD, BLU, "#ffffff"],                          // 하트브레이커(큰 리액터)
    ["MK33",  BASE,   SIL,  SIL2, RED,  RED, BLU, BLU],                                 // 실버 센추리온
    ["MK41",  BASE,   "#4b5057", "#2f3338", SIL,  "#8a939b", BLU, BLU],                 // 본즈(뼈대)
    ["MK42",  BASE,   GOLD, GOLD2, RED, GOLD, BLU, BLU],                                // 금색이 많은 슈트
    ["MK43",  BASE,   RED,  RED2, GOLD, GOLD, BLU, BLU],
    ["MK44",  BUSTER, RED,  RED2, GOLD, GOLD, BLU, BLU],                                // 헐크버스터
    ["MK46",  BASE,   RED,  RED2, SIL,  GOLD, BLU, BLU],
    ["MK47",  BASE,   "#e02a33", "#a51a22", GOLD, GOLD, BLU, BLU],
    ["MK50",  TRI,    "#a5121b", "#6e0c12", GOLD, GOLD, BLU, BLU],                      // 나노 슈트
    ["MK85",  BASE,   "#b5161e", "#7a0e14", "#f0c050", "#f0c050", BLU, BLU],
  ];
  const COLS = s => ({ O: "#160709", M: s[2], L: s[3], A: s[4], F: s[5], E: s[6], X: s[7] });

  const CUP = ["KKKKKKKK..", "KWWWWWWKKK", "KBBBBBBK.K", "KWWWWWWK.K", "KWWTTWWKKK", "KWWWWWWK..", ".KWWWWK...", "..KKKK...."];
  const CUPC = { K: "#2a1012", W: "#ffffff", B: "#6b3d1f", T: "#2fd0c8" };
  const HEART = [".P.P.", "PPPPP", "PPPPP", ".PPP.", "..P.."], HEARTC = { P: "#ff6fa8" };

  const cv = document.createElement("canvas"); cv.id = "jvPx";
  cv.style.cssText = "position:absolute;left:0;top:0;pointer-events:none;z-index:0;image-rendering:pixelated";
  const g = cv.getContext("2d");
  const on = () => document.body.classList.contains("jarvis");
  const $ = s => document.querySelector(s);
  function attach() { const pv = $("#previewPane"); if (!pv) return false; const rx = $("#jvReactor"); if (rx) rx.after(cv); else pv.prepend(cv); return true; }
  if (!attach()) addEventListener("load", attach);

  function spr(rows, cols, x, y, flip, sc) {
    sc = sc || S; const w = rows[0].length;
    for (let r = 0; r < rows.length; r++) for (let c = 0; c < w; c++) {
      const ch = rows[r][flip ? w - 1 - c : c]; if (ch === ".") continue;
      g.fillStyle = cols[ch]; g.fillRect(Math.round(x + c * sc), Math.round(y + r * sc), sc, sc);
    }
  }

  // 날 수 있는 곳: 미리보기 칸 전체(영상 뒤도 지나간다). 쉴 곳: 영상 양옆 빈자리
  let A = null, at = 0;
  function area() {
    const pv = $("#previewPane"), v = $("#cv"); if (!pv || !v) return null;
    const P = pv.getBoundingClientRect(), V = v.getBoundingClientRect(), L = $("#hxL"), R = $("#hxR");
    const l = L ? L.getBoundingClientRect().right - P.left : 0, r = R ? R.getBoundingClientRect().left - P.left : P.width;
    const V2 = { x0: V.left - P.left, x1: V.right - P.left, y0: V.top - P.top, y1: V.bottom - P.top };
    const rest = [];
    if (V2.x0 - l > 100) rest.push({ x0: l + 10, x1: V2.x0 - 70 });
    if (r - V2.x1 > 100) rest.push({ x0: V2.x1 + 10, x1: r - 70 });
    return { w: P.width, h: P.height, top: 24, bot: P.height - 150, l, r, V: V2, rest };
  }
  const rnd = (a, b) => a + Math.random() * (b - a);
  function target(fly) {   // fly: 아무 데나(영상 뒤로 지나가도 됨), 아니면 빈자리에서 쉬기
    if (!fly && A.rest.length) { const z = A.rest[Math.floor(Math.random() * A.rest.length)]; return { x: rnd(z.x0, z.x1), y: rnd(A.top, A.bot) }; }
    return { x: rnd(A.l, A.r - 70), y: rnd(A.top, A.bot) };
  }

  let next = 0;
  const team = [];
  function spawn(k) {
    const s = SUITS[next++ % SUITS.length], fromL = Math.random() < .5;
    const b = { s, cols: COLS(s), x: fromL ? -90 : A.w + 20, y: rnd(A.top, A.bot), wait: 0, flip: !fromL, mode: "enter", life: rnd(20, 32) + k * 6, heart: 0, scan: 0, blink: rnd(1, 4), seed: Math.random() * 9 };
    const t = target(true); b.tx = t.x; b.ty = t.y; return b;
  }
  let last = performance.now(), scanT = 2;

  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(.05, (now - last) / 1000); last = now;
    if (!on() || !cv.isConnected) { if (cv.width) g.clearRect(0, 0, cv.width, cv.height); return; }
    if (now - at > 1000 || !A) { A = area(); at = now; } if (!A) return;
    if (cv.width !== Math.round(A.w) || cv.height !== Math.round(A.h)) { cv.width = Math.round(A.w); cv.height = Math.round(A.h); }
    g.clearRect(0, 0, cv.width, cv.height);
    while (team.length < 4) team.push(spawn(team.length));
    const HX = window.HX || {}, playing = HX.playing && HX.playing(), lvl = HX.level ? HX.level() : -60;
    const busy = HX.jobs && HX.jobs().some(j => j.age < 30);
    const cupZ = A.rest[0] || { x0: A.l + 10 }, cup = { x: cupZ.x0 + 6, y: A.bot + 40 };

    // 커피잔 + 김
    spr(CUP, CUPC, cup.x, cup.y, false);
    for (let i = 0; i < 3; i++) {
      const k = ((now / 900 + i / 3) % 1); g.fillStyle = `rgba(220,240,255,${.5 * (1 - k)})`;
      g.fillRect(Math.round(cup.x + (2 + i * 2) * S + Math.sin(k * 6 + i) * 3), Math.round(cup.y - 3 - k * 26), S, S);
    }

    scanT -= dt;
    team.forEach((b, i) => {
      const big = b.s[1] === BUSTER, W = b.s[1][0].length * S;
      b.life -= dt;
      if (b.life < 0 && b.mode !== "leave" && !(playing && i === 0)) { b.mode = "leave"; b.tx = b.x < A.w / 2 ? -120 : A.w + 40; b.ty = rnd(A.top, A.bot); }
      if (playing && i === 0) { b.mode = "watch"; b.tx = A.V.x1 + 18; b.ty = A.V.y0 + (A.V.y1 - A.V.y0) * .28; }
      else if (b.mode === "watch") { b.mode = "wander"; b.wait = .3; }
      const dx = b.tx - b.x, dy = b.ty - b.y, dist = Math.hypot(dx, dy), flying = dist > 3;
      if (flying) { const sp = Math.min(dist, (big ? 70 : 115) * dt); b.x += dx / dist * sp; b.y += dy / dist * sp; if (Math.abs(dx) > 2) b.flip = dx < 0; }
      else if (b.mode === "leave") { team[i] = spawn(0); return; }
      else if (b.mode !== "watch") {
        b.wait -= dt;
        if (b.mode === "cup" && b.wait < 1.6 && !b.heart) b.heart = 1.4;
        if (b.wait <= 0) {
          const r = Math.random();
          if (b.mode !== "cup" && !big && r < .15 && A.rest.length) { b.mode = "cup"; b.tx = cup.x + 34; b.ty = cup.y - 70; b.wait = 3; }
          else { b.mode = "wander"; const t = target(r < .45); b.tx = t.x; b.ty = t.y; b.wait = rnd(1, 3.5); }
        }
      }
      if (b.mode === "watch") b.flip = true;
      const bob = b.mode === "watch" ? Math.max(0, (lvl + 45) / 45) * 7 * Math.abs(Math.sin(now / 110)) : Math.sin(now / 420 + b.seed) * 3;
      const bx = b.x, by = b.y - bob, H = b.s[1].length * S;
      // 발 분사 불꽃
      const fl = (flying ? 4 : 2) + (Math.random() * 2 | 0), feet = big ? [8, 13] : b.s[1] === BOX ? [5.5, 9.5] : [5.5, 8.5];
      for (const fx of feet) for (let k = 0; k < fl; k++) {
        g.fillStyle = k < 1 ? "#fff6c0" : k < 2 ? "#ffd23f" : "#ff7a1a"; g.globalAlpha = 1 - k / (fl + 1);
        g.fillRect(Math.round(bx + (b.flip ? (b.s[1][0].length - 1 - fx) : fx) * S), Math.round(by + H + k * S), S, S);
      }
      g.globalAlpha = 1;
      g.shadowColor = b.cols.X; g.shadowBlur = 8 + Math.sin(now / 300 + b.seed) * 4;
      spr(b.s[1], b.cols, bx, by, b.flip);
      g.shadowBlur = 0;
      b.blink -= dt; if (b.blink < -.15) b.blink = rnd(2, 5);
      if (b.blink < 0) { const er = b.s[1] === BOX ? 2 : 3; const row = b.s[1][er].replace(/E/g, b.s[1] === BOX ? "M" : "F"); spr([row], b.cols, bx, by + er * S, b.flip); }
      // 머리 위 번호
      g.font = "bold 10px Bahnschrift, Consolas, monospace"; g.textAlign = "center";
      g.fillStyle = "rgba(0,0,0,.55)"; g.fillRect(bx + W / 2 - 16, by - 15, 32, 12);
      g.fillStyle = "#b8f3ff"; g.fillText(b.s[0], bx + W / 2, by - 5);
      // 스캔 빛(뒤에서 일이 돌 때 가끔, 한 벌씩)
      if (busy && scanT <= 0 && !flying && b.mode !== "leave") { b.scan = .9; scanT = rnd(2.5, 5); }
      if (b.scan > 0) {
        b.scan -= dt; const dir = b.flip ? -1 : 1, sx = bx + (b.flip ? 0 : W), sy = by + 9 * S;
        const len = 60 * (1 - Math.abs(b.scan - .45) / .45);
        const grd = g.createLinearGradient(sx, sy, sx + dir * len, sy); grd.addColorStop(0, "rgba(127,244,255,.9)"); grd.addColorStop(1, "rgba(127,244,255,0)");
        g.fillStyle = grd; g.beginPath(); g.moveTo(sx, sy); g.lineTo(sx + dir * len, sy - 14); g.lineTo(sx + dir * len, sy + 14); g.fill();
      }
      if (b.heart > 0) { b.heart -= dt; spr(HEART, HEARTC, bx + 5 * S, by - 26 - (1.4 - b.heart) * 14, false, 2); }
    });
  }
  requestAnimationFrame(frame);
})();
