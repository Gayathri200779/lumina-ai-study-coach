(function () {
  "use strict";
  const esc = LuminaUI.esc;
  const $ = (id) => document.getElementById(id);

  async function load() {
    const ctx = await LuminaUI.boot("dashboard");
    if (!ctx) return;
    const { user, profile } = ctx;
    const db = Lumina.client();
    const name = (profile.full_name || (user.user_metadata && user.user_metadata.full_name) || user.email || "Student").split(" ")[0];
    const hour = new Date().getHours();
    $("greeting").textContent = `${hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening"}, ${name}`;
    $("greetingSub").textContent = profile.goals && profile.goals.length ? `Goal: ${profile.goals.slice(0, 2).join(" · ")}` : "Your private space for notes, revision and AI study tools.";
    $("dailyTarget").textContent = `${profile.daily_study_minutes || 60} min daily study goal`;

    const today = Lumina.todayISO();
    const [notesRes, planRes, cardsRes, subjects, progress, reminders] = await Promise.all([
      db.from("notes").select("*").order("updated_at", { ascending: false }).limit(5),
      db.from("planner_items").select("*").order("date", { ascending: true, nullsFirst: false }),
      db.from("flashcards").select("id,due_at,subject,front").order("due_at", { ascending: true }),
      Lumina.getSubjectNames(),
      Lumina.getProgressMap(),
      Lumina.getReminders().catch(() => []),
    ]);
    const notes = notesRes.data || [];
    const planner = planRes.data || [];
    const cards = cardsRes.data || [];
    const subjectsWithData = [...new Set([...(profile.subjects || []), ...subjects, ...Object.keys(progress), ...notes.map((n) => n.subject), ...planner.map((p) => p.subject)].filter(Boolean))].sort((a, b) => a.localeCompare(b));
    const due = cards.filter((c) => !c.due_at || new Date(c.due_at) <= new Date());

    $("statSubjects").textContent = subjectsWithData.length;
    $("statNotes").textContent = notesRes.data ? (await db.from("notes").select("id", { count: "exact", head: true })).count || 0 : 0;
    $("statDue").textContent = due.length;
    const done = planner.filter((p) => p.completed).length;
    $("statPlan").textContent = planner.length ? `${done}/${planner.length}` : "0";

    if (!subjectsWithData.length) {
      $("subjectGrid").innerHTML = LuminaUI.emptyHtml("📚", "Add your first subject", "Subjects you add will appear here with progress, notes and revision tools.", '<a class="btn btn-primary btn-sm" href="profile-setup.html">Add subjects</a>');
    } else {
      $("subjectGrid").innerHTML = subjectsWithData.slice(0, 8).map((s) => {
        const p = progress[s] || {};
        const unitPct = calcUnitPct(p);
        return `<a class="mini-card" href="subject.html?subject=${encodeURIComponent(s)}">
          <div class="row-between"><strong>${esc(s)}</strong><span class="badge badge-soft">${esc(p.mode_progress ? "Mode: " + p.mode_progress : "Open")}</span></div>
          <div class="progress-track" style="margin:9px 0"><div class="progress-fill" style="width:${unitPct}%"></div></div>
          <span class="small muted">Units ${unitPct}% complete</span>
        </a>`;
      }).join("");
    }

    const todays = planner.filter((p) => p.date === today);
    const upcoming = planner.filter((p) => p.date && p.date > today && !p.completed).slice(0, 3);
    const show = [...todays, ...upcoming].slice(0, 5);
    $("todayList").innerHTML = show.length ? show.map((p) => `<div class="list-item">
      <div class="grow"><strong style="${p.completed ? "text-decoration:line-through;opacity:.6" : ""}">${esc(p.title)}</strong>
      <div class="small muted">${esc(p.subject || p.category || "Study")}${!p.date ? "" : " · " + (p.date === today ? "Today" : LuminaUI.localDate(p.date + "T12:00:00"))}</div></div>
      <span class="badge ${p.completed ? "badge-ok" : "badge-soft"}">${p.completed ? "Done" : "To do"}</span>
    </div>`).join("") : `<p class="small muted">No activities scheduled today. Generate a plan for your week.</p>`;

    const soon = reminders.filter((r) => !r.dismissed).slice(0, 3);
    $("reminderList").innerHTML = soon.length ? soon.map((r) => `<div class="list-item"><div class="grow"><strong class="small">${esc(r.title)}</strong><div class="small muted">${LuminaUI.localDateTime(r.remind_at)}</div></div><span class="badge badge-soft">${esc(r.kind || "study")}</span></div>`).join("") : `<p class="small muted">No reminders yet.</p>`;

    $("recentNotes").innerHTML = notes.length ? notes.map((n) => `<a class="list-item" href="my-notes.html?note=${encodeURIComponent(n.id)}">
      <div class="grow"><strong>${esc(n.title)}</strong><div class="small muted">${esc(n.subject || "General")} · ${LuminaUI.localDate(n.updated_at)}</div></div><span aria-hidden="true">›</span>
    </a>`).join("") : `<p class="small muted">No notes yet. Capture your first note from the notes page.</p>`;

    const weak = await loadWeakInsight();
    if (weak) {
      $("insightTitle").textContent = "Focus next";
      $("insightText").textContent = weak;
    }
  }

  function calcUnitPct(p) {
    const units = Array.isArray(p.units) ? p.units : [];
    if (units.length) return Math.round(units.filter((u) => u && u.completed).length / units.length * 100);
    return Math.max(0, Math.min(100, Number(p.completion_percent) || 0));
  }

  async function loadWeakInsight() {
    const db = Lumina.client();
    const { data } = await db.from("learning_progress").select("weak_topics").order("updated_at", { ascending: false }).limit(3);
    const latest = (data || []).map((r) => r.weak_topics && r.weak_topics.summary).filter(Boolean)[0];
    if (latest) return String(latest).slice(0, 200);
    const { data: attempts } = await db.from("quiz_attempts").select("id").limit(1);
    if (!attempts || !attempts.length) return "";
    return "You have quiz history. Open insights to see your weakest topics and next revision steps.";
  }

  load().catch((error) => Lumina.showFatal(error));
})();
