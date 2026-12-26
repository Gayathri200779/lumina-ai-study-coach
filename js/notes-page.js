(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const esc = LuminaUI.esc;
  let notes = [];
  let subjects = [];

  function renderFilter() {
    const current = $("noteFilter").value;
    $("noteFilter").innerHTML = `<option value="">All subjects</option>` + subjects.map((s) => `<option value="${esc(s)}" ${s === current ? "selected" : ""}>${esc(s)}</option>`).join("");
  }

  function renderList() {
    const q = $("noteSearch").value.trim().toLowerCase();
    const subject = $("noteFilter").value;
    const list = notes.filter((n) => (!subject || n.subject === subject) && (!q || [n.title, n.content, n.subject, n.unit].join(" ").toLowerCase().includes(q)));
    $("notesList").innerHTML = list.length
      ? list.map((n) => `<article class="list-item" style="align-items:flex-start">
          <div class="grow">
            <div class="row-between"><strong>${esc(n.title)}</strong><span class="badge badge-soft">${esc(n.subject || "General")}</span></div>
            <div class="small muted" style="margin:4px 0">${n.unit ? esc(n.unit) + " · " : ""}${LuminaUI.localDate(n.updated_at || n.created_at)} · ${esc(n.source || "manual")}</div>
            <p class="small" style="white-space:pre-wrap;max-height:120px;overflow:hidden;margin:6px 0">${esc((n.content || "").slice(0, 260))}${(n.content || "").length > 260 ? "…" : ""}</p>
            <div class="row-end" style="margin-top:8px">
              <button class="btn btn-sm btn-soft" data-edit="${esc(n.id)}">Open / edit</button>
              <button class="btn btn-sm btn-danger" data-delete="${esc(n.id)}">Delete</button>
            </div>
          </div>
        </article>`).join("")
      : LuminaUI.emptyHtml("📝", q || subject ? "No matching notes" : "No notes yet", q || subject ? "Try a different search or subject filter." : "Create your first note with the editor on the left.");
  }

  function resetEditor() {
    $("noteForm").reset();
    $("noteId").value = "";
    $("editorTitle").textContent = "New note";
    $("cancelEditBtn").hidden = true;
    const fallback = subjects[0] || "General";
    if (!$("noteSubject").value) $("noteSubject").value = fallback;
  }

  function openEditor(id) {
    const n = notes.find((x) => x.id === id);
    if (!n) return;
    $("noteId").value = n.id;
    $("noteTitle").value = n.title || "";
    $("noteSubject").value = n.subject || "General";
    $("noteUnit").value = n.unit || "";
    $("noteContent").value = n.content || "";
    $("editorTitle").textContent = "Edit note";
    $("cancelEditBtn").hidden = false;
    $("editorCard").scrollIntoView({ behavior: "smooth", block: "start" });
    $("noteTitle").focus();
  }

  async function remove(id) {
    if (!confirm("Delete this note permanently? This cannot be undone.")) return;
    const { error } = await Lumina.client().from("notes").delete().eq("id", id);
    if (error) { Lumina.toast(Lumina.friendlyDbError(error), "error"); return; }
    notes = notes.filter((n) => n.id !== id);
    if ($("noteId").value === id) resetEditor();
    renderList();
    Lumina.toast("Note deleted.", "ok");
  }

  async function start() {
    const ctx = await LuminaUI.boot("notes");
    if (!ctx) return;
    const db = Lumina.client();
    subjects = await Lumina.getSubjectNames();
    $("subjectOptions").innerHTML = subjects.map((s) => `<option value="${esc(s)}"></option>`).join("");
    renderFilter();
    resetEditor();
    notes = await Lumina.loadNotes();
    const allSubjects = [...new Set([...subjects, ...notes.map((n) => n.subject)].filter(Boolean))].sort();
    subjects = allSubjects;
    $("subjectOptions").innerHTML = subjects.map((s) => `<option value="${esc(s)}"></option>`).join("");
    renderFilter();
    renderList();
    const wanted = new URLSearchParams(location.search).get("note");
    if (wanted) openEditor(wanted);

    $("noteSearch").addEventListener("input", renderList);
    $("noteFilter").addEventListener("change", renderList);
    $("newNoteBtn").addEventListener("click", () => { resetEditor(); $("noteTitle").focus(); });
    $("cancelEditBtn").addEventListener("click", resetEditor);
    $("notesList").addEventListener("click", (e) => {
      const edit = e.target.closest("[data-edit]");
      if (edit) return openEditor(edit.dataset.edit);
      const del = e.target.closest("[data-delete]");
      if (del) remove(del.dataset.delete).catch((err) => Lumina.toast(err.message, "error"));
    });
    $("noteForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const btn = $("saveNoteBtn");
      const id = $("noteId").value;
      const payload = {
        title: $("noteTitle").value.trim(),
        subject: $("noteSubject").value.trim() || "General",
        unit: $("noteUnit").value.trim(),
        content: $("noteContent").value,
        updated_at: new Date().toISOString(),
      };
      if (!payload.title) { Lumina.toast("Please add a title.", "error"); return; }
      LuminaUI.setBusy(btn, true, "Saving…");
      try {
        let saved;
        if (id) {
          const res = await db.from("notes").update(payload).eq("id", id).select().single();
          if (res.error) throw res.error;
          saved = res.data;
        } else {
          payload.user_id = ctx.user.id;
          payload.source = "manual";
          const res = await db.from("notes").insert(payload).select().single();
          if (res.error) throw res.error;
          saved = res.data;
        }
        const existing = notes.findIndex((n) => n.id === saved.id);
        if (existing >= 0) notes[existing] = saved; else notes.unshift(saved);
        notes.sort((a, b) => new Date(b.updated_at || b.created_at) - new Date(a.updated_at || a.created_at));
        if (!subjects.includes(saved.subject)) {
          subjects = [...subjects, saved.subject].sort();
          $("subjectOptions").innerHTML = subjects.map((s) => `<option value="${esc(s)}"></option>`).join("");
          renderFilter();
          Lumina.addSubjects([saved.subject]).catch(() => {});
        }
        renderList();
        $("noteId").value = saved.id;
        $("editorTitle").textContent = "Edit note";
        $("cancelEditBtn").hidden = false;
        Lumina.toast("Note saved to your account.", "ok");
      } catch (error) {
        Lumina.toast(Lumina.friendlyDbError(error), "error");
      } finally {
        LuminaUI.setBusy(btn, false);
      }
    });
  }

  start().catch((error) => Lumina.showFatal(error));
})();
