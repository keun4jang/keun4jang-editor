// 자비스 테마를 더 아이언맨답게: 머리줄 헬멧 아이콘, 처음 열 때 부팅 화면, 미리보기 칸의 조준선·록온(영상은 가리지 않음).
// body.jarvis 일 때만. 부팅 화면의 숫자는 모두 실제 프로젝트 값이다.
(function () {
  const $ = s => document.querySelector(s);
  const on = () => document.body.classList.contains("jarvis");

  // ---- 머리줄 헬멧(빨강 투구 + 금색 얼굴판 + 빛나는 눈) ----
  const helm = document.createElement("span"); helm.id = "jvHelm";
  helm.innerHTML = `<svg viewBox="0 0 40 48" width="22" height="26"><defs><linearGradient id="jvG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffd76a"/><stop offset="1" stop-color="#c98f1d"/></linearGradient>
    <linearGradient id="jvR" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#e2323a"/><stop offset="1" stop-color="#7d0d13"/></linearGradient></defs>
    <path d="M20 1C9 1 3 9 3 20c0 9 2 17 6 22l6 5h10l6-5c4-5 6-13 6-22C37 9 31 1 20 1z" fill="url(#jvR)" stroke="#2a0507"/>
    <path d="M20 8c-7 0-11 4-11 11v8l4 10 3 6h8l3-6 4-10v-8c0-7-4-11-11-11z" fill="url(#jvG)" stroke="#5c3b07" stroke-width=".8"/>
    <path class="eye" d="M11 21l7 2v2l-7-1zM29 21l-7 2v2l7-1z" fill="#bff6ff"/>
    <path d="M15 36h10M16 39h8" stroke="#5c3b07" stroke-width="1"/></svg>`;
  const hdr = $("header"), nm = $("#appName"); if (hdr && nm) hdr.insertBefore(helm, nm);

  // ---- 미리보기: 조준선(빈자리에서 마우스를 따라감) + 영상 위에 올리면 영상 바깥에 록온 꺾쇠 ----
  const pv = $("#previewPane");
  const ret = document.createElement("div"); ret.id = "jvRet";
  ret.innerHTML = `<svg viewBox="-40 -40 80 80" width="80" height="80"><circle r="22" fill="none" stroke="#ffb547" stroke-width="1.2" stroke-dasharray="6 4"/><circle r="3" fill="#ff4d5e"/>
    <path d="M-34 0h-6M34 0h6M0-34v-6M0 34v6" stroke="#5ce1ff" stroke-width="1.5"/><path d="M-14-30a32 32 0 0 1 28 0M-14 30a32 32 0 0 0 28 0" fill="none" stroke="#5ce1ff" stroke-width="1"/></svg><b></b>`;
  const lock = document.createElement("div"); lock.id = "jvLock"; lock.innerHTML = "<i></i><i></i><i></i><i></i><b>TARGET LOCKED · 릴스 미리보기</b>";
  if (pv) { pv.appendChild(ret); pv.appendChild(lock); }
  let mx = -1, my = -1;
  pv && pv.addEventListener("mousemove", e => { const P = pv.getBoundingClientRect(); mx = e.clientX - P.left; my = e.clientY - P.top; });
  pv && pv.addEventListener("mouseleave", () => { mx = -1; });
  function hud() {
    requestAnimationFrame(hud);
    if (!on() || !pv) { ret.style.display = lock.style.display = "none"; return; }
    const v = $("#cv"); if (!v) return;
    const P = pv.getBoundingClientRect(), V = v.getBoundingClientRect();
    const inV = mx >= 0 && mx + P.left >= V.left && mx + P.left <= V.right && my + P.top >= V.top && my + P.top <= V.bottom;
    const panel = [...document.querySelectorAll(".hxCol")].some(c => { const r = c.getBoundingClientRect(); return mx + P.left >= r.left && mx + P.left <= r.right; });
    ret.style.display = mx >= 0 && !inV && !panel ? "block" : "none";
    if (ret.style.display === "block") { ret.style.transform = `translate(${mx - 40}px, ${my - 40}px)`; ret.querySelector("b").textContent = `X${Math.round(mx)} Y${Math.round(my)}`; }
    lock.style.display = inV ? "block" : "none";
    if (inV) Object.assign(lock.style, { left: V.left - P.left - 12 + "px", top: V.top - P.top - 12 + "px", width: V.width + 24 + "px", height: V.height + 24 + "px" });
  }
  requestAnimationFrame(hud);

  // ---- 부팅 화면(처음 열 때 한 번, 약 3초. 누르면 바로 닫힘) ----
  function boot() {
    if (!on() || sessionStorage.getItem("jvBooted")) return;
    sessionStorage.setItem("jvBooted", "1");
    const ov = document.createElement("div"); ov.id = "jvBoot";
    ov.innerHTML = `<div class="core"><i></i><i></i><i></i></div><pre></pre>`;
    document.body.appendChild(ov);
    const pre = ov.querySelector("pre");
    Promise.all([fetch("/api/project").then(r => r.json()).catch(() => ({})), fetch("/api/status").then(r => r.json()).catch(() => ({})), fetch("/api/config").then(r => r.json()).catch(() => ({}))]).then(([p, st, c]) => {
      const reels = (p.reels || []).length, ss = Object.values(st.sources || {}), nT = ss.filter(s => s.transcript).length, nP = ss.filter(s => s.proxy).length;
      const lines = ["J.A.R.V.I.S. 온라인", `프로젝트  ${c.name || ""}`, `릴스      ${reels}개 불러옴`, `원본      ${ss.length}개 · 받아쓰기 ${nT}/${ss.length} · 영상 ${nP}/${ss.length}`, "슈트 군단 출격 준비", "모든 시스템 정상. 편집을 시작하세요."];
      let i = 0, k = 0;
      const typ = setInterval(() => {
        if (i >= lines.length) { clearInterval(typ); setTimeout(close, 700); return; }
        k++; pre.textContent = lines.slice(0, i).map(s => "▸ " + s).join("\n") + (i < lines.length ? "\n▸ " + lines[i].slice(0, k) : "");
        if (k >= lines[i].length) { i++; k = 0; }
      }, 22);
    });
    function close() { ov.classList.add("out"); setTimeout(() => ov.remove(), 600); }
    ov.onclick = close;
  }
  setTimeout(boot, 300);
  fetch("/api/config").then(r => r.json()).then(() => setTimeout(boot, 50)).catch(() => {});
})();

// ---- 슈트 제작실(내보내기 현황): 몇 벌째 만드는지, 릴스마다 진행률, 전체 완료 예정 시각 ----
// 내보내는 중이거나 끝난 지 2분 안일 때만 오른쪽 아래에 뜬다(영상은 가리지 않음). 머리를 누르면 접힌다.
(function () {
  const on = () => document.body.classList.contains("jarvis");
  const box = document.createElement("div"); box.id = "jvForge";
  box.innerHTML = `<div class="hd"><span class="ring"><svg viewBox="0 0 60 60"><circle class="bg" cx="30" cy="30" r="25"/><circle class="fg" cx="30" cy="30" r="25"/><circle class="spin" cx="30" cy="30" r="19"/></svg><b>0%</b></span>
    <div><div class="t">MARK FABRICATION <i>· 슈트 제작실</i></div><div class="n"></div><div class="e"></div></div></div><div class="ls"></div>`;
  document.body.appendChild(box);
  box.querySelector(".hd").onclick = e => { if (e.target.closest(".ring")) return openFull(); box.classList.toggle("min"); };
  // ---- 퍼센트 원을 누르면: 전체 화면 제작 현황(jarvis_forge.js) ----
  function openFull() { if (window.JVF) { JVF.open(); tick(); } }
  // 머리줄 '제작실' 버튼: 내보내는 게 없어도 전체 화면을 연다(자비스 화면에서만 보임)
  const fb = document.createElement("button"); fb.id = "jvForgeBtn"; fb.title = "내보내기 현황 전체 화면(제작실)"; fb.textContent = "◉ 제작실";
  fb.onclick = e => { e.stopPropagation(); openFull(); };
  const eb = document.getElementById("exportBtn"); if (eb) eb.parentNode.insertBefore(fb, eb); else { const hdr = document.querySelector("header"); if (hdr) hdr.appendChild(fb); }
  const hm = s => new Date(s * 1000).toTimeString().slice(0, 8);
  const span = s => s >= 3600 ? `${Math.floor(s / 3600)}시간 ${Math.round(s % 3600 / 60)}분` : s >= 60 ? `${Math.floor(s / 60)}분 ${Math.round(s % 60)}초` : `${Math.max(0, Math.round(s))}초`;
  const esc = s => String(s).replace(/[&<>]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));
  async function tick() {
    if (!on()) { box.style.display = "none"; return; }
    let q, st; try { st = await (await fetch("/api/status")).json(); q = st.queue; } catch (e) { return; }
    const now = Date.now() / 1000, run = (q && q.running) || [];
    const recent = q && q.last_end && now - q.last_end < 120;
    if (window.JVF && JVF.isOpen()) JVF.update(q, run, now, st);
    if (!q || (!run.length && !recent)) { box.style.display = "none"; return; }
    box.style.display = "block"; box.classList.toggle("busy", run.length > 0);
    const pct = Math.round((run.length ? q.frac : 1) * 100);
    box.querySelector(".ring b").textContent = pct + "%";
    box.querySelector(".fg").style.strokeDashoffset = String(157 * (1 - pct / 100));
    const num = Math.min(q.total, q.done + q.errors + 1);
    box.querySelector(".n").innerHTML = run.length
      ? `<b>${run.length}벌</b> 제작 중 · 이번 묶음 <b>${q.done}/${q.total}</b> 완료` + (q.errors ? ` · <span class="er">실패 ${q.errors}</span>` : "")
      : `제작 완료 · 이번 묶음 <b>${q.done}/${q.total}</b>` + (q.errors ? ` · <span class="er">실패 ${q.errors}</span>` : "");
    box.querySelector(".e").innerHTML = run.length
      ? (q.eta ? `완료 예정 <b>${hm(q.eta)}</b> <span>(약 ${span(q.eta - now)} 남음)</span>` : `완료 시각 계산 중…`)
      : `${hm(q.last_end)} 마지막 완료 · 오늘 완성 ${q.today}개`;
    box.querySelector(".ls").innerHTML = run.slice(0, 6).map((r, i) =>
      `<div class="it"><span class="mk">MK${String(num + i).padStart(2, "0")}</span><span class="nm">${esc(r.id)} · ${esc(r.name)}</span><span class="pc">${r.progress}%</span><div class="bar"><i style="width:${r.progress}%"></i></div></div>`).join("")
      + (run.length > 6 ? `<div class="more">+ ${run.length - 6}벌 더</div>` : "");
  }
  setInterval(tick, 1500); tick();
})();
