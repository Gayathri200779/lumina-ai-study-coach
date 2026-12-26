(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const esc = LuminaUI.esc;
  const unwrap = (d) => (d && d.result) || d || {};
  let ctx, materials = [], answer = "", sources = [], lastQuestion = "", busy = false;

  function notice(msg, type) {
    const b = $("anNotice"); if (!msg) { b.hidden = true; return; }
    b.hidden = false; b.className = "notice " + (type === "error" ? "error" : type === "warn" ? "warn" : "ok"); b.textContent = msg;
  }

  function renderList() {
    const searchable = materials.filter((m) => m.extracted_text && m.extracted_text.trim().length >= 20);
    if (!searchable.length) {
      $("anList").innerHTML = `<div class="empty-state" style="padding:16px"><span>📄</span><h3>No searchable PDFs yet</h3><p class="small muted">Upload a PDF in a subject workspace. Lumina extracts its text so you can ask grounded questions.</p><a class="btn btn-sm btn-primary" href="subject.html">Upload a PDF</a></div>`;
      return;
    }
    $("anList").innerHTML = searchable.slice(0, 30).map((m, i) => `<label class="checkbox-row list-item" style="padding:8px 10px;margin-bottom:6px">
      <input type="checkbox" data-mat="${esc(m.id)}" ${i < 3 ? "checked" : ""}/>
      <span class="grow"><strong>${esc(m.name)}</strong><div class="small muted">${esc(m.subject || "General")} · ${m.page_count ? m.page_count + " pages · " : ""}${Math.round(m.extracted_text.length / 1000)}k chars</div></span></label>`).join("");
  }

  function selectedIds() {
    return [...document.querySelectorAll("[data-mat]:checked")].map((el) => el.dataset.mat);
  }

  function renderAnswer() {
    if (!answer) { $("anCopyBtn").hidden = true; $("anSaveBtn").hidden = true; return; }
    $("anCopyBtn").hidden = false; $("anSaveBtn").hidden = false;
    $("anAnswer").innerHTML = `<div class="bubble user"><strong>Question:</strong> ${esc(lastQuestion)}</div>
      <div class="bubble ai">${LuminaUI.md(answer)}</div>
      ${sources.length ? `<div class="small muted" style="margin-top:12px">Sources from your notes</div><div class="chip-list" style="margin-top:6px">${sources.map((s) => `<span class="source-chip" title="${esc(s.quote || "")}">📄 ${esc(s.name)}${s.page ? " · p. " + esc(String(s.page)) : ""}${s.quote ? " — “" + esc(s.quote.slice(0, 120)) + "”" : ""}</span>`).join("")}</div>` : `<div class="small muted" style="margin-top:12px">No specific source excerpt was returned. Treat the answer with care.</div>`}`;
  }

  async function ask() {
    if (busy) return;
    const ids = selectedIds();
    const question = $("anQuestion").value.trim();
    if (!ids.length) return notice("Select at least one searchable PDF to ask about.", "error");
    if (question.length < 3) return notice("Please write a question first.", "error");
    busy = true; notice("");
    answer = ""; sources = []; lastQuestion = question;
    const btn = $("anAskBtn"); LuminaUI.setBusy(btn, true, "Reading your notes…");
    $("anAnswer").innerHTML = `<div class="bubble ai"><div class="spinner" aria-label="Thinking"></div> Searching your PDFs and asking Gemini…</div>`;
    try {
      const data = await Lumina.apiAI("ask_notes", { question, materialIds: ids });
      const result = unwrap(data);
      answer = String(result.answer || "").trim();
      sources = Array.isArray(result.sources) ? result.sources : [];
      if (!answer) throw new Error("Gemini did not return a usable answer. Please try again.");
      renderAnswer();
      Lumina.toast(`Answer grounded in ${data.searched_materials || ids.length} document(s).`, "ok");
    } catch (error) {
      answer = "";
      $("anAnswer").innerHTML = `<div class="bubble error">${esc(error.message || "Could not answer from your notes.")}</div>`;
      notice(error.message || "Ask Your Notes failed.", "error");
    } finally { busy = false; LuminaUI.setBusy(btn, false); }
  }

  async function start() {
    ctx = await LuminaUI.boot("ask"); if (!ctx) return;
    materials = await Lumina.loadMaterials().catch(() => []);
    const wanted = new URLSearchParams(location.search).get("subject");
    if (wanted) materials = materials.filter((m) => m.subject === wanted);
    renderList();
    $("anAskBtn").addEventListener("click", ask);
    $("anClearBtn").addEventListener("click", () => { answer = ""; sources = []; lastQuestion = ""; notice(""); $("anQuestion").value = ""; $("anAnswer").innerHTML = `<div class="empty-state"><span>📄</span><h3>Ask a question</h3><p>Pick your PDFs and ask a question.</p></div>`; $("anCopyBtn").hidden = true; $("anSaveBtn").hidden = true; });
    $("anList").addEventListener("change", (e) => {
      if (e.target.matches("[data-mat]") && selectedIds().length > 8) { e.target.checked = false; notice("You can search up to 8 documents at once.", "warn"); }
    });
    $("anCopyBtn").addEventListener("click", async () => { try { await navigator.clipboard.writeText(answer); Lumina.toast("Copied.", "ok"); } catch (e) { Lumina.toast("Could not copy automatically.", "warn"); } });
    $("anSaveBtn").addEventListener("click", async () => {
      if (!answer) return;
      const btn = $("anSaveBtn"); LuminaUI.setBusy(btn, true, "Saving…");
      try {
        const first = materials.find((m) => m.id === selectedIds()[0]);
        const subject = (first && first.subject) || "General";
        const title = ("Q: " + lastQuestion).slice(0, 120);
        const content = `${answer}\n\n---\nSources: ${sources.map((s) => s.name + (s.page ? " (p. " + s.page + ")" : "")).join(", ") || "N/A"}`;
        const { error } = await Lumina.client().from("notes").insert({ user_id: ctx.user.id, title, subject, unit: "", content, source: "ask-notes" });
        if (error) throw error;
        Lumina.toast("Saved to My Notes.", "ok");
      } catch (error) { Lumina.toast(Lumina.friendlyDbError(error), "error"); }
      finally { LuminaUI.setBusy(btn, false); }
    });
  }
  start().catch((error) => Lumina.showFatal(error));
})();
