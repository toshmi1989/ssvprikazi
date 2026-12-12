/* Буйруқ — Word плагини. Оддий JS (қурилиш керак эмас). Талаб: Word (Microsoft 365, WebView2) ёки Word Online. */
(function () {
  "use strict";

  var TOKEN_KEY = "buyruq_token";
  var TYPE_KEY = "buyruq_doctype";
  var AUTHOR_TAG = "Маслаҳатчи ·";
  var HILITE = "#FFF2A8";
  var SEV = { critical: "Жиддий хато", major: "Муҳим", minor: "Майда", advice: "Маслаҳат" };

  var $ = function (id) { return document.getElementById(id); };
  var state = { findings: [], draftId: null, busy: false };
  // Word нинг эски версияларида изоҳ ва кузатув режими API си йўқ («NotImplemented»): шунда фақат белгилаш қиламиз.
  var HAS_COMMENTS = true;
  var HAS_TRACKING = true;
  var stage = "";
  function supported(ver) { try { return Office.context.requirements.isSetSupported("WordApi", ver); } catch (e) { return true; } }

  /* ---------- хотира ---------- */
  function store(key, val) {
    try { localStorage.setItem(key, val); } catch (e) { /* йўқ */ }
    try { Office.context.roamingSettings.set(key, val); Office.context.roamingSettings.saveAsync(); } catch (e) { /* йўқ */ }
  }
  function load(key) {
    var v = null;
    try { v = localStorage.getItem(key); } catch (e) { /* йўқ */ }
    if (!v) { try { v = Office.context.roamingSettings.get(key); } catch (e) { /* йўқ */ } }
    return v || "";
  }
  function forget(key) {
    try { localStorage.removeItem(key); } catch (e) { /* йўқ */ }
    try { Office.context.roamingSettings.remove(key); Office.context.roamingSettings.saveAsync(); } catch (e) { /* йўқ */ }
  }
  function getDraftId() {
    try { var v = Office.context.document.settings.get("buyruq_draft"); return v ? Number(v) : null; } catch (e) { return null; }
  }
  function setDraftId(id) {
    state.draftId = id;
    try { Office.context.document.settings.set("buyruq_draft", id); Office.context.document.settings.saveAsync(); } catch (e) { /* йўқ */ }
  }

  /* ---------- сервер ---------- */
  function headers() { return { "Authorization": "Bearer " + load(TOKEN_KEY), "Content-Type": "application/json" }; }
  function api(path, opts) {
    opts = opts || {};
    opts.headers = headers();
    return fetch(path, opts);
  }

  /* ---------- Word ---------- */
  function wordRun(fn) { return Word.run(fn); }

  function pickNeedle(quote) {
    if (!quote) return null;
    var parts = quote.split(/[\r\n\t\u000b]/).map(function (s) { return s.trim(); }).filter(Boolean);
    if (!parts.length) return null;
    var s = parts[0];
    var full = parts.length === 1;
    if (s.indexOf("^") >= 0) { // Word қидирувида «^» — махсус белги
      var seg = s.split("^").sort(function (a, b) { return b.length - a.length; })[0].trim();
      s = seg; full = false;
    }
    if (s.length > 250) { s = s.slice(0, 250); full = false; }
    if (s.length < 3) return null;
    return { text: s, full: full };
  }

  /** Цитатани ҳужжатдан топади. Қайтаради {range, full} ёки null. */
  async function locate(ctx, quote) {
    var n = pickNeedle(quote);
    if (!n) return null;
    var body = ctx.document.body;
    var tries = [n.text];
    if (n.text.length > 80) tries.push(n.text.slice(0, 80));
    for (var i = 0; i < tries.length; i++) {
      var res = body.search(tries[i], { matchCase: true });
      res.load("items");
      await ctx.sync();
      if (res.items.length > 0) return { range: res.items[0], full: n.full && i === 0, needle: tries[i] };
    }
    return null;
  }

  var HL_LEN = 80;
  /** Белгилаш диапазони: цитатанинг фақат бошланиши (абзацни бутунлай бўяб юбормаслик учун). */
  async function markRange(ctx, hit) {
    if (!hit.needle || hit.needle.length <= HL_LEN) return hit.range;
    var cut = hit.needle.slice(0, HL_LEN);
    var sp = cut.lastIndexOf(" ");
    if (sp > 30) cut = cut.slice(0, sp);
    var sub = hit.range.search(cut, { matchCase: true });
    sub.load("items");
    await ctx.sync();
    return sub.items.length ? sub.items[0] : hit.range;
  }

  async function clearMark(ctx, f) {
    if (!f.quote) return;
    var hit = await locate(ctx, f.quote);
    if (!hit) return;
    var r = await markRange(ctx, hit);
    r.font.highlightColor = null;
    await ctx.sync();
  }

  async function clearOldMarks(old) {
    if (!old.length) return;
    try { await wordRun(async function (ctx) { for (var i = 0; i < old.length; i++) { try { await clearMark(ctx, old[i]); } catch (e) { /* қолдириб кетамиз */ } } }); } catch (e) { /* йўқ */ }
  }

  function commentText(f) {
    var lines = [AUTHOR_TAG + " " + (SEV[f.severity] || f.severity) + " · №" + f.id + (f.section_label ? " · " + f.section_label : ""), f.problem];
    if (f.explanation) lines.push(f.explanation);
    if (f.suggestion) lines.push("Таклиф: " + f.suggestion);
    if (f.norm) lines.push("Асос: " + f.norm + (f.norm_quote ? " — «" + f.norm_quote + "»" : ""));
    if (f.basis === "opinion") lines.push("(Бу фикр, меъёр эмас.)");
    return lines.join("\n");
  }

  async function getText() {
    var text = "";
    await wordRun(async function (ctx) {
      var b = ctx.document.body;
      b.load("text");
      await ctx.sync();
      text = b.text;
    });
    return text.replace(/\r\n?/g, "\n");
  }

  async function removeOldComments() {
    if (!HAS_COMMENTS) return;
    try { await removeOldCommentsRaw(); } catch (e) { HAS_COMMENTS = false; }
  }
  async function removeOldCommentsRaw() {
    await wordRun(async function (ctx) {
      var cs = ctx.document.body.getComments();
      cs.load("items/content");
      await ctx.sync();
      var any = false;
      cs.items.forEach(function (c) {
        if (c.content && c.content.indexOf(AUTHOR_TAG) === 0) {
          try { c.getRange().font.highlightColor = null; } catch (e) { /* йўқ */ }
          c.delete();
          any = true;
        }
      });
      if (any) await ctx.sync();
    });
  }

  async function removeComment(ctx, id) {
    if (!HAS_COMMENTS) return;
    var cs = ctx.document.body.getComments();
    cs.load("items/content");
    await ctx.sync();
    var token = "№" + id;
    cs.items.forEach(function (c) {
      var head = (c.content || "").split("\n")[0];
      if (c.content && c.content.indexOf(AUTHOR_TAG) === 0 && head.split(" · ").indexOf(token) >= 0) {
        try { c.getRange().font.highlightColor = null; } catch (e) { /* йўқ */ }
        c.delete();
      }
    });
    await ctx.sync();
  }

  /** Барча изоҳларни ҳужжатга қўяди. Қайтаради: {placed, commented}. */
  async function placeAll(findings, withHighlight) {
    var placed = 0, commented = 0;
    await wordRun(async function (ctx) {
      for (var i = 0; i < findings.length; i++) {
        var f = findings[i];
        f.anchored = false; f.full = false;
        var hit = await locate(ctx, f.quote);
        var range = hit ? hit.range : null;
        if (range) {
          f.anchored = true; f.full = hit.full; placed++;
          if (withHighlight) { try { var mr = await markRange(ctx, hit); mr.font.highlightColor = HILITE; await ctx.sync(); } catch (e) { /* белгилаш мумкин эмас */ } }
        } else if (HAS_COMMENTS) {
          range = ctx.document.body.paragraphs.getFirst().getRange("Whole");
        }
        if (HAS_COMMENTS && range) {
          try {
            range.insertComment((f.anchored ? "" : "(Ҳужжатда аниқ жой топилмади) ") + commentText(f));
            await ctx.sync();
            commented++;
          } catch (e) {
            HAS_COMMENTS = false; // бу Word да изоҳ API си ишламайди
          }
        }
      }
    });
    return { placed: placed, commented: commented };
  }

  async function showFinding(f) {
    await wordRun(async function (ctx) {
      var hit = await locate(ctx, f.quote);
      if (hit) { hit.range.select(); await ctx.sync(); }
    });
  }

  async function applySuggestion(f) {
    await wordRun(async function (ctx) {
      var doc = ctx.document;
      var prev = null;
      if (HAS_TRACKING) {
        try {
          doc.load("changeTrackingMode");
          await ctx.sync();
          prev = doc.changeTrackingMode;
          doc.changeTrackingMode = Word.ChangeTrackingMode.trackAll; // Word да «Қабул қилиш/Рад этиш» билан ҳал қиласиз
          await ctx.sync();
        } catch (e) { HAS_TRACKING = false; prev = null; }
      }
      var hit = await locate(ctx, f.quote);
      if (!hit || !hit.full) throw new Error("Парча ҳужжатда ўзгарган ёки кўп қаторли: таклифни қўлда қўйинг.");
      var ins = hit.range.insertText(f.suggestion, "Replace");
      try { ins.font.highlightColor = null; } catch (e) { /* йўқ */ }
      await ctx.sync();
      if (prev !== null) { doc.changeTrackingMode = prev; await ctx.sync(); }
      try { await removeComment(ctx, f.id); } catch (e) { /* изоҳ аллақачон йўқ */ }
    });
  }

  async function dropFinding(f) {
    await wordRun(async function (ctx) {
      try { await clearMark(ctx, f); } catch (e) { /* белги йўқ */ }
      await removeComment(ctx, f.id);
    });
  }

  /* ---------- интерфейс ---------- */
  function esc(s) { return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); }

  function setStatus(msg, busy) {
    var el = $("status");
    el.hidden = !msg;
    el.textContent = msg || "";
    el.className = "status" + (busy ? " busy" : "");
  }

  function copyText(t) {
    try {
      var ta = document.createElement("textarea");
      ta.value = t; ta.style.position = "fixed"; ta.style.opacity = "0";
      document.body.appendChild(ta); ta.select(); document.execCommand("copy"); document.body.removeChild(ta);
      return true;
    } catch (e) { return false; }
  }

  function render() {
    var box = $("result");
    if (!state.findings.length) { box.innerHTML = ""; return; }
    box.innerHTML = state.findings.map(function (f, i) {
      var canApply = f.suggestion && f.quote && f.anchored && f.full && !f.done;
      return '<div class="card ' + esc(f.severity) + (f.done ? " done" : "") + '" data-i="' + i + '">' +
        '<div class="chips"><span class="chip ' + esc(f.severity) + '">' + esc(SEV[f.severity] || f.severity) + "</span>" +
        (f.section_label ? '<span class="chip">' + esc(f.section_label) + "</span>" : "") +
        (f.anchored === false ? '<span class="chip warn">жойи топилмади</span>' : "") +
        (f.done ? '<span class="chip">' + esc(f.done) + "</span>" : "") + "</div>" +
        '<div class="problem">' + esc(f.problem) + "</div>" +
        (f.explanation ? '<div class="expl">' + esc(f.explanation) + "</div>" : "") +
        (f.suggestion ? '<div class="sugg">' + esc(f.suggestion) + "</div>" : "") +
        (f.norm ? '<div class="norm">Асос: ' + esc(f.norm) + (f.norm_url ? ' · <a href="' + esc(f.norm_url) + '" target="_blank" rel="noreferrer">lex.uz ↗</a>' : "") + "</div>" : "") +
        (f.done ? "" : '<div class="btns">' +
          (f.quote ? '<button data-act="show">Кўрсатиш</button>' : "") +
          (canApply ? '<button data-act="apply">Қўллаш (кузатув режимида)</button>' : "") +
          (f.suggestion && !canApply ? '<button data-act="copy">Таклифни нусхалаш</button>' : "") +
          '<button data-act="skip">Ўтказиб юбориш</button></div>') +
        "</div>";
    }).join("");
  }

  function setBusy(b) {
    state.busy = b;
    $("review").disabled = b;
    $("forceReview").disabled = b;
  }

  function fail(e) {
    setStatus("", false);
    var el = $("status");
    el.hidden = false;
    el.className = "status";
    el.style.background = "#fef2f2";
    el.style.borderColor = "#fecaca";
    el.style.color = "#991b1b";
    var code = e && e.code ? " [" + e.code + (stage ? " · " + stage : "") + "]" : (stage ? " [" + stage + "]" : "");
    var msg = (e && e.message) || String(e);
    if (e && e.code === "NotImplemented" || msg === "NotImplemented") msg = "Word нинг бу версияси бу функцияни қўллаб-қувватламайди. Word янгироқ версияси (Microsoft 365) керак.";
    el.textContent = msg + code;
    setTimeout(function () { el.style.cssText = ""; }, 12000);
  }

  async function review(force) {
    if (state.busy) return;
    setBusy(true);
    $("summary").hidden = true; $("cost").hidden = true;
    try {
      stage = "матнни ўқиш"; setStatus("Ҳужжат матнини ўқияпман…", true);
      var text = await getText();
      if (text.trim().length < 30) throw new Error("Ҳужжатда текшириш учун матн етарли эмас.");
      stage = "сервер"; var res = await api("/api/addin/review", { method: "POST", body: JSON.stringify({ text: text, draft_id: state.draftId, doc_type: $("docType").value, force: !!force }) });
      if (res.status === 401) { forget(TOKEN_KEY); showSetup("Токен нотўғри. Созламалардан янгисини олинг."); throw new Error("Токен нотўғри."); }
      if (!res.ok || !res.body) throw new Error("Сервер жавоб бермади (" + res.status + ")");
      var reader = res.body.getReader();
      var dec = new TextDecoder();
      var buf = "";
      var done = null;
      for (;;) {
        var chunk = await reader.read();
        if (chunk.done) break;
        buf += dec.decode(chunk.value, { stream: true });
        var lines = buf.split("\n");
        buf = lines.pop();
        for (var i = 0; i < lines.length; i++) {
          if (!lines[i].trim()) continue;
          var ev = JSON.parse(lines[i]);
          if (ev.type === "step") setStatus(ev.step + (ev.detail ? " — " + ev.detail : ""), true);
          else if (ev.type === "error") throw new Error(ev.message);
          else if (ev.type === "done") done = ev;
        }
      }
      if (!done) throw new Error("Жавоб тўлиқ келмади. Қайта уриниб кўринг.");
      var r = done.result;
      setDraftId(r.draft_id);
      var prevFindings = state.findings;
      state.findings = r.findings;
      if ($("putComments").checked) {
        stage = "изоҳларни қўйиш"; setStatus("Изоҳларни ҳужжатга қўяпман…", true);
        await removeOldComments();
        await clearOldMarks(prevFindings);
        var r2 = await placeAll(state.findings, $("highlight").checked);
        setStatus("Тайёр: " + state.findings.length + " та фикр, " + r2.placed + " таси сўзга боғланди" + (HAS_COMMENTS ? "." : ". Бу Word да изоҳ қўйиб бўлмайди: сариқ белги ва шу рўйхат ишлатилади."), false);
      } else {
        state.findings.forEach(function (f) { f.anchored = undefined; });
        setStatus("Тайёр: " + state.findings.length + " та очиқ изоҳ.", false);
      }
      if (r.summary) { $("summary").textContent = r.summary; $("summary").hidden = false; }
      if (done.cost && done.cost.usd != null) { $("cost").textContent = "Харажат ≈ $" + done.cost.usd.toFixed(3); $("cost").hidden = false; }
      else if (r.reused) { $("cost").textContent = "Ҳужжат ўзгармаган: аввалги натижа, токен сарфланмади."; $("cost").hidden = false; }
      $("forceReview").hidden = false;
      var web = $("openWeb");
      web.hidden = false;
      web.onclick = function (ev) {
        ev.preventDefault();
        var url = location.origin + "/drafts/" + r.draft_id;
        try { Office.context.ui.openBrowserWindow(url); } catch (e) { window.open(url, "_blank"); }
      };
      render();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  }

  async function decide(f, status, text) {
    try { await api("/api/addin/finding", { method: "POST", body: JSON.stringify({ id: f.id, status: status, final_text: text || "" }) }); } catch (e) { /* белги платформада қолмаса ҳам, ҳужжат тўғри */ }
  }

  function onResultClick(ev) {
    var btn = ev.target.closest && ev.target.closest("button[data-act]");
    if (!btn) return;
    var card = btn.closest(".card");
    var f = state.findings[Number(card.getAttribute("data-i"))];
    var act = btn.getAttribute("data-act");
    (async function () {
      try {
        if (act === "show") await showFinding(f);
        else if (act === "copy") { setStatus(copyText(f.suggestion) ? "Таклиф нусхаланди." : "Нусхалаб бўлмади: матнни белгилаб олинг.", false); }
        else if (act === "apply") {
          btn.disabled = true;
          await applySuggestion(f);
          f.done = "қўлланди ✓";
          await decide(f, "accepted", f.suggestion);
          render();
        } else if (act === "skip") {
          btn.disabled = true;
          try { await dropFinding(f); } catch (e) { /* изоҳ йўқ */ }
          f.done = "ўтказиб юборилди";
          await decide(f, "rejected");
          render();
        }
      } catch (e) {
        btn.disabled = false;
        fail(e);
      }
    })();
  }

  function showSetup(err) {
    $("setup").hidden = false; $("main").hidden = true;
    var el = $("setupErr");
    el.hidden = !err; el.textContent = err || "";
  }

  async function showMain() {
    var res = await api("/api/addin/meta");
    if (res.status === 401) { forget(TOKEN_KEY); showSetup("Токен нотўғри."); return; }
    if (!res.ok) { showSetup("Серверга уланиб бўлмади (" + res.status + ")."); return; }
    var meta = await res.json();
    var sel = $("docType");
    sel.innerHTML = meta.docTypes.map(function (t) { return '<option value="' + esc(t.id) + '">' + esc(t.label) + "</option>"; }).join("");
    var last = load(TYPE_KEY);
    if (last) sel.value = last;
    sel.onchange = function () { store(TYPE_KEY, sel.value); };
    $("setup").hidden = true; $("main").hidden = false;
    if (!meta.aiReady) setStatus("Сунъий ақл уланмаган: платформа Созламаларида калитни киритинг.", false);
    state.draftId = getDraftId();
    HAS_COMMENTS = supported("1.4");
    HAS_TRACKING = supported("1.4");
  }

  function init() {
    $("saveToken").onclick = async function () {
      var t = $("token").value.trim();
      if (!t) return;
      store(TOKEN_KEY, t);
      try { await showMain(); } catch (e) { showSetup("Хато: " + e.message); }
    };
    $("review").onclick = function () { void review(false); };
    $("forceReview").onclick = function () { void review(true); };
    $("result").addEventListener("click", onResultClick);
    $("resetToken").onclick = function (e) { e.preventDefault(); forget(TOKEN_KEY); showSetup(""); };
    if (load(TOKEN_KEY)) showMain().catch(function (e) { showSetup("Хато: " + e.message); });
    else showSetup("");
  }

  if (window.Office && Office.onReady) Office.onReady(function () { init(); });
  else document.addEventListener("DOMContentLoaded", function () { document.body.insertAdjacentHTML("afterbegin", '<p class="err">Office.js юкланмади: интернетни текширинг.</p>'); });
})();
