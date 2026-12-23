// 현재 자막 카드(오른쪽 위): 재생바 위치의 자막을 보여 주고 그 자리에서 바로 고친다.
// 쉼 구간 컷으로 한 자막이 여러 클립에 나뉘어 있으면(같은 원본 시각·글) 함께 고친다.
(function () {
  const $ = s => document.querySelector(s);
  const fmt = t => { const m = Math.floor(t / 60); return m + ":" + (t % 60).toFixed(1).padStart(4, "0"); };
  const ko = $("#nsKo"), en = $("#nsEn");
  let last = "", cur = null, targets = [], editing = false, saveT = 0, editT = 0;
  const fit = el => { el.style.height = "auto"; el.style.height = el.scrollHeight + "px"; };

  function findTargets(r, s) {   // 같은 자막(나뉜 조각 포함)의 원본 객체들
    const o = r.clips[s.i].subs[s.j]; const out = [];
    r.clips.forEach(c => (c.subs || []).forEach(x => { if (x === o || (Math.abs(x.s - o.s) < 1e-3 && Math.abs(x.e - o.e) < 1e-3 && x.ko === o.ko && (x.en || "") === (o.en || ""))) out.push(x); }));
    return out;
  }
  function loop() {
    requestAnimationFrame(loop);
    if (editing) {
      // 고치는 중에 마우스로 재생바를 옮기면(재생 중이 아닐 때): 고친 것을 바로 저장하고 새 위치의 자막으로 넘어간다
      let t2; try { t2 = tReel; } catch (e) { return; }
      const jumped = playing ? Math.abs(t2 - editT) > 0.3 : Math.abs(t2 - editT) >= 0.01;   // 재생 중엔 갑자기 건너뛴 것만
      editT = t2; if (!jumped) return;
      flush(); editing = false; $("#nowSub").classList.remove("editing");
      if (document.activeElement === ko || document.activeElement === en) document.activeElement.blur();
      last = "";
    }
    let r, subs, t;
    try { r = reel(); if (!r) return; subs = reelSubs(r); t = tReel; } catch (e) { return; }
    const k = subs.findIndex(s => t >= s.t0 && t < s.t1), s = subs[k];
    const key = r.id + "|" + k + "|" + (s ? s.ko + "\u0001" + s.en + s.t0.toFixed(2) + s.t1.toFixed(2) : "") + "|" + document.querySelectorAll(".tsub").length;
    if (key === last) return; last = key; cur = s || null;
    targets = s ? findTargets(r, s) : [];
    $("#nsInfo").textContent = s ? `${k + 1}/${subs.length} · ${fmt(s.t0)}–${fmt(s.t1)} (${(s.t1 - s.t0).toFixed(1)}초)` : `자막 없음 · ${subs.length}개`;
    ko.value = s ? (s.ko || "") : ""; en.value = s ? (s.en || "") : "";
    ko.disabled = en.disabled = !s; fit(ko); fit(en);
    document.querySelectorAll(".tsub.now").forEach(e => e.classList.remove("now"));
    if (s) { const el = document.querySelector(`.tsub[data-i="${s.i}"][data-j="${s.j}"]`); if (el) el.classList.add("now"); }
  }
  function flush() { if (saveT) { clearTimeout(saveT); saveT = 0; try { changed(false); } catch (e) {} } }
  function apply(field, val) {
    targets.forEach(x => x[field] = val);
    try { draw(); } catch (e) {}
    clearTimeout(saveT); saveT = setTimeout(() => { saveT = 0; try { changed(false); } catch (e) {} }, 400);
  }
  [[ko, "ko"], [en, "en"]].forEach(([el, f]) => {
    el.addEventListener("focus", () => { try { editT = tReel; } catch (e) {} editing = true; $("#nowSub").classList.add("editing"); });
    el.addEventListener("blur", () => setTimeout(() => {
      if (document.activeElement === ko || document.activeElement === en) return;
      if (!editing) return;
      editing = false; $("#nowSub").classList.remove("editing"); last = "";
      try { if (document.querySelector('#tabSubs.on, #tabSubs.active') || $("#tabSubs").offsetParent) renderSubs(); } catch (e) {}
    }, 0));
    el.addEventListener("input", () => { el.value = el.value.replace(/\n/g, " "); fit(el); apply(f, el.value); });
    el.addEventListener("keydown", e => {
      if (e.key === "Enter") { e.preventDefault(); el.blur(); }
      if (e.key === "Escape") { el.blur(); }
      e.stopPropagation();
    });
  });
  requestAnimationFrame(loop);
})();
