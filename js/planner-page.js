(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const esc = LuminaUI.esc;
  let ctx = null;
  let items = [];
  let subjects = [];
  let profile = null;
  let weekAnchor = Lumina.todayISO();
  let draft = null;

  function addDays(iso, days) {
    const d = new Date(iso + "T12:00:00");
    d.setDate(d.getDate() + days);
    return d.toISOString().slice(0, 10);
  }
  function mondayOf(iso) {
    const d = new Date(iso + "T12:00:00");
    const day = (d.getDay() + 6) % 7;
    d.setDate(d.getDate() - day);
    return d.toISOString().slice(0, 10);
  }
  function notice(message, type) {
    const box = $("planNotice");
    if (!message) { box.hidden = true; return; }
    box.hidden = false;
    box.className = "notice " + (type === "error" ? "error" : type === "warn" ? "warn" : "ok");
    box.textContent = message;
  }

  function renderWeek() {
    const monday = mondayOf(weekAnchor);
    const week = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
    $("weekStart").value = monday;
    $("weekTitle").textContent = "Your week · " + Lumina.formatDate(monday, { day: "numeric", month: "short" });
    const count = items.filter((it) => it.date && week.includes(it.date)).length;
    $("weekSubtitle").textContent = `${count} ${count === 1 ? "activity" : "activities"} planned`;
    $("weekGrid").innerHTML = week.map((iso) => {
      const dayItems = items.filter((it) => it.date === iso);
      const isToday = iso === Lumina.todayISO();
      return `<div class="day-col ${isToday ? "today" : ""}">
        <div class="row-between"><strong>${Lumina.formatDate(iso, { weekday: "short" })}</strong><span class="small ${isToday ? "badge badge-ok" : "muted"}">${isToday ? "Today" : Lumina.formatDate(iso, { day: "numeric", month: "short" })}</span></div>
        <div class="divider-line" style="margin:8px 0"></div>
        ${dayItems.length ? dayItems.map((it) => `<div class="planner-task ${it.completed ? "done" : ""}" style="margin-bottom:8px">
          <label class="checkbox-row" style="align-items:flex-start">
            <input type="checkbox" data-toggle="${esc(it.id)}" ${it.completed ? "checked" : ""}/>
            <span class="grow">
              <strong style="text-decoration:${it.completed ? "line-through" : "none"}">${esc(it.title)}</strong>
              <div class="small muted">${esc(it.subject || "General")} · ${esc(it.category || "Study")}</div>
              ${it.description ? `<div class="small" style="margin-top:4px">${esc(it.description)}</div>` : ""}
            </span>
          </label>
          <div class="row-end" style="margin-top:6px"><button class="btn btn-sm btn-danger" data-delete="${esc(it.id)}">Remove</button></div>
        </div>`).join("") : `<div class="small muted">Free day</div>`}
      </div>`;
    }).join("");
  }

  function renderDraft() {
    if (!draft) { $("planPreview").hidden = true; return; }
    $("planPreview").hidden = false;
    $("planSummary").textContent = draft.goal_summary || "Suggested weekly plan";
    $("planItems").innerHTML = draft.items.map((it, idx) => `<div class="list-item" data-draft="${idx}" style="align-items:flex-start">
      <div class="grow">
        <div class="row" style="flex-wrap:wrap;gap:8px">
          <input class="input" type="date" value="${esc(it.date)}" data-field="date" aria-label="Date" style="max-width:160px"/>
          <input class="input grow" value="${esc(it.title)}" data-field="title" maxlength="300" aria-label="Activity" style="min-width:160px"/>
          <input class="input" value="${esc(it.subject || "")}" data-field="subject" aria-label="Subject" list="subjectOptions" style="max-width:150px"/>
        </div>
        <textarea class="input" rows="2" data-field="description" aria-label="Description" style="margin-top:8px">${esc(it.description || "")}</textarea>
        <div class="row-between" style="margin-top:6px"><span class="small muted">${escapeChip(it.minutes)}</span><button class="btn btn-sm btn-danger" type="button" data-remove-draft="${idx}">Remove</button></div>
      </div>
    </div>`).join("");
    function escapeChip(m) { return m ? esc(String(m)) + " minutes" : ""; }
  }

  function renderAll() {
    renderWeek();
    renderDraft();
  }

  async function reload() {
    items = await Lumina.loadPlannerItems();
    renderWeek();
  }

  async function syncReminders() {
    try { await Lumina.syncPlannerReminders(); await Lumina.refreshReminderBadge(); } catch (e) { /* reminders are optional if schema not yet applied */ }
  }

  async function start() {
    ctx = await LuminaUI.boot("planner");
    if (!ctx) return;
    profile = ctx.profile || {};
    subjects = await Lumina.getSubjectNames();
    $("subjectOptions").innerHTML = subjects.map((s) => `<option value="${esc(s)}"></option>`).join("");
    $("itemDate").value = Lumina.todayISO();
    $("weekStart").value = mondayOf(Lumina.todayISO());
    $("minutesPerDay").value = Math.min(720, Math.max(15, Number(profile.daily_study_minutes) || 60));
    await reload();
    renderAll();

    $("plannerForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const title = $("itemTitle").value.trim();
      if (!title) return Lumina.toast("Please add an activity title.", "error");
      const btn = $("addItemBtn");
      LuminaUI.setBusy(btn, true, "Adding…");
      try {
        await Lumina.savePlannerItem({
          id: ctx.user.id,
          title,
          subject: $("itemSubject").value.trim() || subjects[0] || "General",
          category: $("itemCategory").value || "Study",
          date: $("itemDate").value || Lumina.todayISO(),
          description: $("itemDescription").value.trim(),
          completed: false,
        }, { isNew: true });
        $("plannerForm").reset();
        $("itemDate").value = Lumina.todayISO();
        await reload();
        await syncReminders();
        Lumina.toast("Added to your planner.", "ok");
      } catch (error) {
        Lumina.toast(Lumina.friendlyDbError(error), "error");
      } finally { LuminaUI.setBusy(btn, false); }
    });

    $("weekGrid").addEventListener("change", async (e) => {
      const cb = e.target.closest("[data-toggle]");
      if (!cb) return;
      const id = cb.dataset.toggle;
      const it = items.find((x) => x.id === id);
      if (!it) return;
      const { error } = await Lumina.client().from("planner_items").update({ completed: cb.checked, updated_at: new Date().toISOString() }).eq("id", id);
      if (error) { cb.checked = !cb.checked; return Lumina.toast(Lumina.friendlyDbError(error), "error"); }
      it.completed = cb.checked;
      renderWeek();
    });
    $("weekGrid").addEventListener("click", async (e) => {
      const del = e.target.closest("[data-delete]");
      if (!del) return;
      if (!confirm("Remove this planner activity?")) return;
      const { error } = await Lumina.client().from("planner_items").delete().eq("id", del.dataset.delete);
      if (error) return Lumina.toast(Lumina.friendlyDbError(error), "error");
      await reload();
      await syncReminders();
      Lumina.toast("Activity removed.", "ok");
    });

    $("prevWeekBtn").addEventListener("click", () => { weekAnchor = addDays(mondayOf(weekAnchor), -7); renderWeek(); });
    $("nextWeekBtn").addEventListener("click", () => { weekAnchor = addDays(mondayOf(weekAnchor), 7); renderWeek(); });
    $("thisWeekBtn").addEventListener("click", () => { weekAnchor = Lumina.todayISO(); renderWeek(); });
    $("weekStart").addEventListener("change", () => { if ($("weekStart").value) { weekAnchor = $("weekStart").value; renderWeek(); } });

    $("generatePlanBtn").addEventListener("click", async () => {
      const btn = $("generatePlanBtn");
      const weekStart = $("weekStart").value || mondayOf(Lumina.todayISO());
      const minutesPerDay = Number($("minutesPerDay").value) || 60;
      notice("Asking Gemini to build your plan…", "warn");
      LuminaUI.setBusy(btn, true, "Generating…");
      try {
        const res = await Lumina.apiAI("study_plan", {
          subject: subjects[0] || "General",
          subjects,
          goals: Array.isArray(profile.goals) ? profile.goals : [],
          weekStart,
          minutesPerDay,
        });
        const result = res.result || {};
        draft = { week_start: weekStart, goal_summary: result.goal_summary || "Suggested plan", items: (result.items || []).map((it) => ({ ...it, minutes: it.minutes || "" })) };
        if (!draft.items.length) throw new Error("Gemini returned an empty plan. Please try again.");
        notice("AI generated a draft plan. Edit anything, then accept it to save.", "ok");
        weekAnchor = weekStart;
        renderAll();
      } catch (error) {
        notice(error.message || "Could not generate a plan right now.", "error");
      } finally { LuminaUI.setBusy(btn, false); }
    });

    $("planItems").addEventListener("input", (e) => {
      const wrap = e.target.closest("[data-draft]");
      if (!wrap || !draft) return;
      const idx = Number(wrap.dataset.draft);
      const field = e.target.dataset.field;
      if (field && draft.items[idx]) draft.items[idx][field] = e.target.value;
    });
    $("planItems").addEventListener("click", (e) => {
      const rm = e.target.closest("[data-remove-draft]");
      if (!rm || !draft) return;
      draft.items.splice(Number(rm.dataset.removeDraft), 1);
      renderDraft();
    });
    $("discardPlanBtn").addEventListener("click", () => { draft = null; notice(""); renderDraft(); });
    $("acceptPlanBtn").addEventListener("click", async () => {
      if (!draft || !draft.items.length) return;
      const btn = $("acceptPlanBtn");
      LuminaUI.setBusy(btn, true, "Saving…");
      try {
        const db = Lumina.client();
        const rows = draft.items.filter((it) => it.title && it.title.trim()).map((it) => ({
          user_id: ctx.user.id,
          title: String(it.title).trim().slice(0, 300),
          category: "Study",
          subject: String(it.subject || "General").trim().slice(0, 120),
          date: it.date || draft.week_start,
          description: [it.description, it.minutes ? `Estimated ${it.minutes} minutes` : ""].filter(Boolean).join(" · ").slice(0, 2000),
          completed: false,
        }));
        if (!rows.length) throw new Error("Add at least one activity to accept the plan.");
        const ins = await db.from("planner_items").insert(rows).select();
        if (ins.error) throw ins.error;
        await db.from("study_plans").insert({
          user_id: ctx.user.id,
          week_start: draft.week_start,
          goal_summary: draft.goal_summary,
          items: draft.items,
          accepted: true,
        });
        draft = null;
        weekAnchor = $("weekStart").value || weekAnchor;
        await reload();
        await syncReminders();
        notice("Your plan was accepted and saved to your planner.", "ok");
        Lumina.toast("Weekly plan saved.", "ok");
        renderAll();
      } catch (error) {
        notice(Lumina.friendlyDbError(error), "error");
      } finally { LuminaUI.setBusy(btn, false); }
    });
  }

  start().catch((error) => Lumina.showFatal(error));
})();
