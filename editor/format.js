// 형식 탭: 원본 파일 형식 보기 + 내보내기 형식 고르기(config.json "export" 에 저장, export.py 가 읽는다)
(function () {
  const el = document.getElementById("tabFormat");
  const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const COLOR = { slog3: "S-Log3 (로그)", none: "일반(Rec.709)", "": "자동" };
  const OPT = {
    codec: [["h264", "H.264 (어디서나 재생, 기본)"], ["hevc", "H.265 / HEVC (같은 화질에 파일 절반)"]],
    size: [[1080, "1080 × 1920 (릴스 표준)"], [720, "720 × 1280 (가볍게)"], [1440, "1440 × 2560"], [2160, "2160 × 3840 (4K 세로)"]],
    fps: [["source", "원본과 같게"], ["24", "24"], ["25", "25"], ["30", "30"], ["60", "60"]],
    crf: [[16, "아주 높음 (CRF 16)"], [18, "높음 (CRF 18, 기본)"], [20, "보통 (CRF 20)"], [23, "작게 (CRF 23)"]],
    preset: [["veryfast", "아주 빠르게 (파일 큼)"], ["fast", "빠르게"], ["medium", "보통 (기본)"], ["slow", "느리게 (파일 작음)"]],
    audio_kbps: [[128, "AAC 128k"], [192, "AAC 192k (기본)"], [256, "AAC 256k"], [320, "AAC 320k"]],
  };
  const LABEL = { codec: "코덱", size: "크기", fps: "초당 프레임", crf: "화질", preset: "인코딩 속도", audio_kbps: "소리" };
  let C = null;

  function fpsText(e) { return e.fps === "source" ? "원본 fps" : e.fps + "fps"; }
  function exportText(e) {
    return `${e.codec === "hevc" ? "H.265" : "H.264"} · ${e.size}×${e.size * 16 / 9} · ${fpsText(e)} · CRF ${e.crf} · AAC ${e.audio_kbps}k · MP4`;
  }
  function srcCard(s) {
    const f = s.fmt || {};
    if (f.error || !f.codec) return `<div class="fmtCard"><h4>원본 · ${esc(s.id)}</h4><div class="fmtNote">형식을 읽지 못했습니다 ${esc(f.error || "")}</div></div>`;
    const rows = [["파일", `${f.container} · ${f.size_gb} GB · ${f.mbps} Mbps`], ["영상", `${f.codec} ${f.profile || ""}`], ["크기", `${f.w} × ${f.h} · ${f.fps} fps`],
      ["색", `${f.depth} ${f.chroma} · ${COLOR[s.color] ?? s.color}${f.color ? " (" + f.color + ")" : ""}`], ["소리", f.audio], ["길이", `${(s.duration / 60).toFixed(1)}분`]];
    return `<div class="fmtCard"><h4>원본 · ${esc(s.label || s.id)}</h4><div class="fmtGrid">${rows.map(([a, b]) => `<span>${a}</span><span>${esc(b)}</span>`).join("")}</div></div>`;
  }
  function render() {
    if (!C) return;
    const e = C.export;
    window.EXPORT_FMT_TEXT = `OUT    ${e.codec.toUpperCase()} ${e.size}x${e.size * 16 / 9} CRF${e.crf}`;
    const sel = k => `<select data-k="${k}">${OPT[k].map(([v, t]) => `<option value="${v}" ${String(v) === String(e[k]) ? "selected" : ""}>${t}</option>`).join("")}</select>`;
    el.innerHTML = C.sources.map(srcCard).join("")
      + `<div class="fmtCard"><h4>내보내기 형식</h4><div class="fmtGrid">${Object.keys(OPT).map(k => `<span>${LABEL[k]}</span>${sel(k)}`).join("")}
         <span>그릇</span><span>MP4 (faststart)</span></div>
         <div class="fmtNote" id="fmtSum">${esc(exportText(e))}</div>
         <div class="fmtNote">바꾸면 바로 저장되고, 그 뒤로 내보내는 릴스부터 적용됩니다(이미 만든 파일은 그대로). 화면 배치는 1080×1920 기준으로 그린 뒤 고른 크기로 줄이거나 키웁니다.</div>
         <div class="row" style="margin-top:8px"><button id="fmtReset">기본값으로</button><span id="fmtSaved" class="fmtNote"></span></div></div>`;
    el.querySelectorAll("select[data-k]").forEach(s => s.onchange = () => save({ [s.dataset.k]: s.value }));
    document.getElementById("fmtReset").onclick = () => save(Object.assign({}, C.exportDefaults));
  }
  async function save(patch) {
    const r = await (await fetch("/api/export_settings", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(patch) })).json();
    if (r.ok) { C.export = r.export; render(); document.getElementById("fmtSaved").textContent = "저장됨 " + new Date().toTimeString().slice(0, 8); }
  }
  fetch("/api/config").then(r => r.json()).then(c => {
    C = c; render();
    const st = document.getElementById("srcStatus");   // 머리줄에 짧게: 원본 → 완성본
    if (st && c.sources[0] && c.sources[0].fmt && c.sources[0].fmt.codec) {
      const f = c.sources[0].fmt; const tip = document.createElement("span"); tip.id = "fmtLine"; tip.style.cssText = "font-size:11px;opacity:.8;margin-left:8px";
      tip.textContent = `원본 ${f.codec} ${f.w}×${f.h} ${f.fps}fps ${f.depth} ${f.chroma} → 완성 ${c.export.codec === "hevc" ? "H.265" : "H.264"} ${c.export.size}×${c.export.size * 16 / 9}`;
      st.after(tip);
      const upd = () => { const e = C.export; tip.textContent = `원본 ${f.codec} ${f.w}×${f.h} ${f.fps}fps ${f.depth} ${f.chroma} → 완성 ${e.codec === "hevc" ? "H.265" : "H.264"} ${e.size}×${e.size * 16 / 9}`; };
      setInterval(upd, 1500);
    }
  }).catch(() => { el.innerHTML = `<div class="empty">형식 정보를 불러오지 못했습니다</div>`; });
})();
