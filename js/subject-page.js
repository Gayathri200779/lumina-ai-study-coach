(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const esc = LuminaUI.esc;
  const MAX_BYTES = 10 * 1024 * 1024;
  const ALLOWED = [
    "application/pdf", "text/plain", "text/markdown", "image/png", "image/jpeg",
    "application/msword", "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ];
  let ctx = null;
  let subject = "";
  let subjects = [];
  let progressRow = null;
  let units = [];
  let materials = [];
  let questions = [];
  let subjectNotes = [];
  let subjectPlan = [];

  function notice(message, type) {
    const box = $("uploadNotice");
    if (!message) { box.hidden = true; return; }
    box.hidden = false;
    box.className = "notice " + (type === "error" ? "error" : type === "warn" ? "warn" : "ok");
    box.textContent = message;
  }

  function renderSubjectOptions() {
    $("subjectSwitch").innerHTML = subjects.map((s) => `<option value="${esc(s)}" ${s === subject ? "selected" : ""}>${esc(s)}</option>`).join("");
  }

  function renderProgress() {
    const done = units.filter((u) => u.completed).length;
    const pct = units.length ? Math.round((done / units.length) * 100) : 0;
    $("progressPercent").textContent = pct + "%";
    $("progressCount").textContent = `${done}/${units.length}`;
    $("progressBar").style.width = pct + "%";
    $("unitList").innerHTML = units.length ? units.map((u, i) => `<div class="list-item" style="padding:8px 10px">
      <label class="checkbox-row grow" style="margin:0"><input type="checkbox" data-unit="${i}" ${u.completed ? "checked" : ""}/><span>${esc(u.name)}</span></label>
      <button class="btn btn-sm btn-ghost" data-remove-unit="${i}" aria-label="Remove unit">✕</button>
    </div>`).join("") : `<div class="small muted">No units yet. Add topics you need to learn or revise.</div>`;
  }

  function renderMaterials() {
    $("materialCount").textContent = `${materials.length} ${materials.length === 1 ? "file" : "files"}`;
    $("materialsList").innerHTML = materials.length ? materials.map((m) => `<div class="list-item">
      <div class="grow">
        <strong>${esc(m.name)}</strong>
        <div class="small muted">${LuminaUI.formatBytes(m.size_bytes)} · ${m.extracted_text ? `${esc(m.extracted_text.length.toLocaleString())} characters searchable` : "stored (text not extracted)"} · ${LuminaUI.localDate(m.created_at)}</div>
      </div>
      <div class="row-end" style="gap:6px">
        <button class="btn btn-sm btn-soft" data-open="${esc(m.id)}">Open</button>
        <button class="btn btn-sm btn-danger" data-delete-material="${esc(m.id)}">Delete</button>
      </div>
    </div>`).join("") : `<div class="small muted">No materials uploaded for this subject yet.</div>`;
  }

  function renderQuestions() {
    $("questionsList").innerHTML = questions.length ? questions.map((q) => `<div class="list-item">
      <span class="grow">${esc(q.question)}</span>
      <button class="btn btn-sm btn-ghost" data-delete-question="${esc(q.id)}" aria-label="Delete question">✕</button>
    </div>`).join("") : `<div class="small muted">No important questions saved yet.</div>`;
  }

  function renderNotes() {
    $("subjectNotes").innerHTML = subjectNotes.length ? subjectNotes.slice(0, 8).map((n) => `<a class="list-item main" href="my-notes.html?note=${esc(n.id)}" style="text-decoration:none;color:inherit">
      <div class="grow"><strong>${esc(n.title)}</strong><div class="small muted">${n.unit ? esc(n.unit) + " · " : ""}${LuminaUI.localDate(n.updated_at || n.created_at)}</div></div>
      <span>→</span>
    </a>`).join("") : `<div class="small muted">No notes in this subject yet. <a href="my-notes.html">Create one</a>.</div>`;
  }

  function renderPlan() {
    $("subjectPlan").innerHTML = subjectPlan.length ? subjectPlan.slice(0, 7).map((p) => `<div class="list-item">
      <label class="checkbox-row grow" style="margin:0"><input type="checkbox" data-plan="${esc(p.id)}" ${p.completed ? "checked" : ""}/><span><strong>${esc(p.title)}</strong><div class="small muted">${p.date ? LuminaUI.localDate(p.date) : "No date"} · ${esc(p.category || "Study")}</div></span></label>
    </div>`).join("") : `<div class="small muted">No upcoming activities for this subject. <a href="study-planner.html">Open planner</a>.</div>`;
  }

  async function loadSubjectData() {
    const db = Lumina.client();
    const uid = ctx.user.id;
    const [prog, matRes, qRes, nRes, pRes] = await Promise.all([
      Lumina.getProgressMap().catch(() => ({})),
      Lumina.loadMaterials().catch(() => []),
      db.from("important_questions").select("*").eq("subject", subject).order("created_at", { ascending: false }),
      db.from("notes").select("*").eq("subject", subject).order("updated_at", { ascending: false }),
      db.from("planner_items").select("*").eq("subject", subject).order("date", { ascending: true }),
    ]);
    progressRow = prog[subject] || null;
    units = Array.isArray(progressRow && progressRow.units) ? progressRow.units : [];
    materials = matRes.filter((m) => m.subject === subject);
    questions = qRes.data || [];
    subjectNotes = nRes.data || [];
    subjectPlan = pRes.data || [];
    renderProgress(); renderMaterials(); renderQuestions(); renderNotes(); renderPlan();
  }

  async function persistUnits() {
    await Lumina.saveProgress(subject, { units, modes: (progressRow && progressRow.modes) || {} });
    renderProgress();
  }

  async function start() {
    ctx = await LuminaUI.boot("subject");
    if (!ctx) return;
    const params = new URLSearchParams(location.search);
    subjects = await Lumina.getSubjectNames();
    if (!subjects.length) subjects = ["General"];
    subject = params.get("subject") || subjects[0] || "General";
    if (!subjects.includes(subject)) {
      subjects = [...subjects, subject];
      Lumina.addSubjects([subject]).catch(() => {});
    }
    $("subjectTitle").textContent = subject;
    $("toolSubject").textContent = subject;
    document.title = `${subject} · Lumina AI Study Coach`;
    renderSubjectOptions();
    const sq = encodeURIComponent(subject);
    $("linkFlash").href = `flashcards.html?subject=${sq}`;
    $("linkQuiz").href = `quiz.html?subject=${sq}`;
    $("linkMind").href = `mindmap.html?subject=${sq}`;
    $("linkAsk").href = `ask-notes.html?subject=${sq}`;
    $("linkAI").href = `ai-study-assistant.html?subject=${sq}`;
    $("linkNotes").href = `my-notes.html`;
    await loadSubjectData();

    $("subjectSwitch").addEventListener("change", (e) => { location.href = `subject.html?subject=${encodeURIComponent(e.target.value)}`; });
    $("addSubjectBtn").addEventListener("click", async () => {
      const name = prompt("New subject name (e.g. Biology):");
      if (!name || !name.trim()) return;
      const clean = name.trim();
      try {
        await Lumina.addSubjects([clean]);
        subjects = [...new Set([...subjects, clean])].sort();
        renderSubjectOptions();
        location.href = `subject.html?subject=${encodeURIComponent(clean)}`;
      } catch (error) { toast.error ? toast.error(error.message) : Lumina.toast(error.message, "error"); }
    });

    $("unitForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const name = $("unitInput").value.trim();
      if (!name) return;
      if (units.some((u) => u.name.toLowerCase() === name.toLowerCase())) return Lumina.toast("That unit already exists.", "warn");
      units.push({ name, completed: false });
      $("unitInput").value = "";
      try { await persistUnits(); } catch (error) { Lumina.toast(Lumina.friendlyDbError(error), "error"); }
    });
    $("unitList").addEventListener("change", async (e) => {
      const cb = e.target.closest("[data-unit]");
      if (!cb) return;
      const idx = Number(cb.dataset.unit);
      if (units[idx]) units[idx].completed = cb.checked;
      try { await persistUnits(); } catch (error) { Lumina.toast(Lumina.friendlyDbError(error), "error"); }
    });
    $("unitList").addEventListener("click", async (e) => {
      const rm = e.target.closest("[data-remove-unit]");
      if (!rm) return;
      units.splice(Number(rm.dataset.removeUnit), 1);
      try { await persistUnits(); } catch (error) { Lumina.toast(Lumina.friendlyDbError(error), "error"); }
    });

    $("questionForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const text = $("questionInput").value.trim();
      if (!text) return;
      const { data, error } = await Lumina.client().from("important_questions").insert({ user_id: ctx.user.id, subject, question: text }).select().single();
      if (error) return Lumina.toast(Lumina.friendlyDbError(error), "error");
      questions.unshift(data);
      $("questionInput").value = "";
      renderQuestions();
    });
    $("questionsList").addEventListener("click", async (e) => {
      const rm = e.target.closest("[data-delete-question]");
      if (!rm) return;
      const { error } = await Lumina.client().from("important_questions").delete().eq("id", rm.dataset.deleteQuestion);
      if (error) return Lumina.toast(Lumina.friendlyDbError(error), "error");
      questions = questions.filter((q) => q.id !== rm.dataset.deleteQuestion);
      renderQuestions();
    });

    $("uploadForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const file = $("materialFile").files[0];
      if (!file) return;
      const type = file.type || "";
      const lower = file.name.toLowerCase();
      if (file.size > MAX_BYTES) return notice("That file is larger than the 10 MB limit.", "error");
      if (!ALLOWED.includes(type) && !/\.(pdf|txt|md|doc|docx|png|jpe?g)$/i.test(lower)) return notice("Unsupported file type. Upload a PDF, TXT/MD, image or Word document.", "error");
      const btn = $("uploadBtn");
      LuminaUI.setBusy(btn, true, "Uploading…");
      notice("Uploading your file securely…", "warn");
      try {
        const db = Lumina.client();
        const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(-120);
        const path = `${ctx.user.id}/${crypto.randomUUID()}-${safeName}`;
        const up = await db.storage.from("study-materials").upload(path, file, { contentType: type || "application/octet-stream", upsert: false });
        if (up.error) throw up.error;
        let text = "";
        let pageCount = 0;
        if (type === "application/pdf" || lower.endsWith(".pdf")) {
          notice("Uploaded. Extracting PDF text…", "warn");
          const ex = await Lumina.extractPdf(file);
          text = (ex.text || "").slice(0, 200000);
          pageCount = ex.pageCount || 0;
        } else if (type.startsWith("text/") || /\.(txt|md)$/i.test(lower)) {
          text = (await file.text()).slice(0, 200000);
        }
        const ins = await db.from("materials").insert({
          user_id: ctx.user.id, subject, name: file.name, mime_type: type || "application/octet-stream",
          size_bytes: file.size, storage_path: path, extracted_text: text, page_count: pageCount,
        }).select().single();
        if (ins.error) {
          await db.storage.from("study-materials").remove([path]);
          throw ins.error;
        }
        materials.unshift(ins.data);
        $("uploadForm").reset();
        renderMaterials();
        notice(text ? "Uploaded and text extracted. You can now ask questions about it." : "Uploaded. Text extraction is available for PDF, TXT and Markdown files.", "ok");
      } catch (error) {
        notice(Lumina.friendlyDbError(error), "error");
      } finally { LuminaUI.setBusy(btn, false); }
    });

    $("materialsList").addEventListener("click", async (e) => {
      const open = e.target.closest("[data-open]");
      if (open) {
        const m = materials.find((x) => x.id === open.dataset.open);
        if (!m) return;
        const res = await Lumina.client().storage.from("study-materials").createSignedUrl(m.storage_path, 3600);
        if (res.error) return Lumina.toast(Lumina.friendlyDbError(res.error), "error");
        window.open(res.data.signedUrl, "_blank", "noopener");
        return;
      }
      const rm = e.target.closest("[data-delete-material]");
      if (!rm) return;
      if (!confirm("Delete this uploaded material? This cannot be undone.")) return;
      const m = materials.find((x) => x.id === rm.dataset.deleteMaterial);
      if (!m) return;
      const db = Lumina.client();
      await db.storage.from("study-materials").remove([m.storage_path]);
      const del = await db.from("materials").delete().eq("id", m.id);
      if (del.error) return Lumina.toast(Lumina.friendlyDbError(del.error), "error");
      materials = materials.filter((x) => x.id !== m.id);
      renderMaterials();
      Lumina.toast("Material deleted.", "ok");
    });

    $("subjectPlan").addEventListener("change", async (e) => {
      const cb = e.target.closest("[data-plan]");
      if (!cb) return;
      const id = cb.dataset.plan;
      const it = subjectPlan.find((p) => p.id === id);
      if (!it) return;
      const up = await Lumina.client().from("planner_items").update({ completed: cb.checked, updated_at: new Date().toISOString() }).eq("id", id);
      if (up.error) { cb.checked = !cb.checked; return Lumina.toast(Lumina.friendlyDbError(up.error), "error"); }
      it.completed = cb.checked;
      renderPlan();
    });
  }

  function toastError(msg) { Lumina.toast(msg, "error"); }
  window.toast = { error: toastError };

  start().catch((error) => Lumina.showFatal(error));
})();
