(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const esc = LuminaUI.esc;
  const unwrap = (d) => (d && d.result) || d || {};
  let ctx, stats = {}, busy = false;

  function notice(msg, type) {
    const b = $("weakNotice"); if (!msg) { b.hidden = true; return; }
    b.hidden = false; b.className = "notice " + (type === "error" ? "error" : type === "warn" ? "warn" : "ok"); b.textContent = msg;
  }

  function bars(rows, emptyText) {
    if (!rows.length) return `<div class="small muted">${esc(emptyText)}</div>`;
    return rows.map((r) => `<div class="bar-row"><span class="small">${esc(r.label)}</span><div class="bar-row track"><div class="bar-row fill ${r.value < 40 ? "warn" : ""}" style="width:${Math.max(0, Math.min(100, r.value))}%"></div></div><strong class="small">${r.value}%</strong></div>`).join("");
  }

  function buildStats(attempts, progress, cards, planner, quizzes) {
    const avg = attempts.length ? Math.round(attempts.reduce((s, a) => s + (Number(a.score) || 0), 0) / attempts.length) : null;
    const done = planner.filter((p) => p.completed).length;
    const planPct = planner.length ? Math.round((done / planner.length) * 100) : 0;
    const now = Date.now();
    const due = cards.filter((c) => !c.dismissed && new Date(c.due_at || now).getTime() <= now).length;
    const bySubject = {};
    attempts.forEach((a) => {
      const s = a.subject || "General";
      if (!bySubject[s]) bySubject[s] = { total: 0, score: 0, topics: {} };
      bySubject[s].total += 1; bySubject[s].score += Number(a.score) || 0;
      const t = a.topic || "General";
      if (!bySubject[s].topics[t]) bySubject[s].topics[t] = { attempts: 0, score: 0, best: 0 };
      bySubject[s].topics[t].attempts++; bySubject[s].topics[t].score += Number(a.score) || 0;
      bySubject[s].topics[t].best = Math.max(bySubject[s].topics[t].best, Number(a.score) || 0);
    });
    const subjectQuiz = Object.entries(bySubject).map(([subject, v]) => ({ subject, attempts: v.attempts || v.total, average_score: Math.round(v.score / v.total), by_topic: Object.entries(v.topics).map(([topic, x]) => ({ topic, attempts: x.attempts, average_score: Math.round(x.score / x.attempts), best_score: x.best })) }));
    const subjectProgress = Object.values(progress).map((p) => {
      const units = Array.isArray(p.units) ? p.units : [];
      return { subject: p.subject, completed_units: units.filter((u) => u.completed).length, total_units: units.length, completion_percent: units.length ? Math.round(units.filter((u) => u.completed).length / units.length * 100) : 0 };
    });
    const hardCards = cards.filter((c) => Number(c.repetitions) === 0 || Number(c.ease) < 2.0).slice(0, 25).map((c) => ({ subject: c.subject, topic: c.topic, repetitions: c.repetitions, ease: c.ease, due_at: c.due_at }));
    const pendingPlanner = planner.filter((p) => !p.completed).slice(0, 25).map((p) => ({ subject: p.subject, date: p.date, title: p.title }));

    $("inAvg").textContent = avg == null ? "—" : avg + "%";
    $("inAttempts").textContent = String(attempts.length);
    $("inPlan").textContent = planPct + "%";
    $("inDue").textContent = String(due);
    const progRows = subjectProgress.filter((p) => p.total_units > 0).map((p) => ({ label: p.subject, value: p.completion_percent }));
    $("inProgress").innerHTML = bars(progRows, "Add study units in a subject workspace to see progress.");
    const quizRows = subjectQuiz.map((q) => ({ label: q.subject, value: q.average_score }));
    $("inQuizBars").innerHTML = bars(quizRows, "No quiz attempts yet. Take a quiz to see scores here.");
    $("inAttemptList").innerHTML = attempts.length ? attempts.slice(0, 12).map((a) => `<div class="list-item"><div class="grow"><strong>${esc(a.topic || a.subject || "Quiz attempt")}</strong><div class="small muted">${esc(a.subject || "General")} · ${LuminaUI.localDateTime(a.created_at)}</div></div><span class="badge ${Number(a.score) >= 70 ? "badge-ok" : Number(a.score) >= 40 ? "badge-soft" : "badge-warn"}">${a.correct_count}/${a.total_count} · ${Math.round(Number(a.score) || 0)}%</span></div>`).join("") : `<div class="small muted">No attempts yet.</div>`;
    $("inSummary").innerHTML = `<div class="list-item"><span class="grow">Notes saved</span><strong>${(stats.notes || []).length}</strong></div>
      <div class="list-item"><span class="grow">Flashcards created</span><strong>${cards.length}</strong></div>
      <div class="list-item"><span class="grow">Saved quizzes</span><strong>${quizzes.length}</strong></div>
      <div class="list-item"><span class="grow">Planner items completed</span><strong>${done}/${planner.length}</strong></div>
      <div class="list-item"><span class="grow">Mind maps saved</span><strong>${stats.maps}</strong></div>
      <div class="list-item"><span class="grow">Uploaded materials</span><strong>${stats.materials}</strong></div>`;

    return {
      quiz: { total_attempts: attempts.length, average_score: avg, by_subject: subjectQuiz },
      progress: { subjects: subjectProgress },
      flashcards: { total: cards.length, due_now: due, hardest_cards: hardCards },
      planner: { total_items: planner.length, completed_items: done, pending: pendingPlanner },
      counts: { notes: (stats.notes || []).length, mind_maps: stats.maps, materials: stats.materials },
    };
  }

  function renderWeak(result) {
    const weak = Array.isArray(result.weak_topics) ? result.weak_topics : [];
    const strengths = Array.isArray(result.strengths) ? result.strengths : [];
    const next = Array.isArray(result.next_steps) ? result.next_steps : [];
    $("weakArea").innerHTML = `<div class="bubble ai" style="margin-bottom:12px">${LuminaUI.md(result.summary || "Analysis complete.")}</div>
      ${weak.length ? `<div class="bento">${weak.map((w) => `<article class="bento-card span-4"><span class="badge ${w.priority === "high" ? "badge-danger" : w.priority === "low" ? "badge-soft" : "badge-warn"}">${esc(w.priority || "medium")} priority</span><h2 class="section-title" style="margin-top:8px">${esc(w.topic)}</h2><div class="small muted">${esc(w.subject || "General")}</div><p class="small" style="margin:8px 0">${esc(w.reason || "")}</p>${(w.activities || []).length ? `<ul class="small" style="padding-left:18px">${w.activities.map((a) => `<li>${esc(a)}</li>`).join("")}</ul>` : ""}</article>`).join("")}</div>` : `<div class="small muted">Gemini did not flag any specific weak topics from the available data.</div>`}
      ${strengths.length ? `<div style="margin-top:14px"><strong>Strengths</strong><ul class="small" style="padding-left:18px">${strengths.map((s) => `<li>${esc(s)}</li>`).join("")}</ul></div>` : ""}
      ${next.length ? `<div style="margin-top:14px"><strong>Next steps</strong><ul class="small" style="padding-left:18px">${next.map((s) => `<li>${esc(s)}</li>`).join("")}</ul></div>` : ""}`;
  }

  async function analyse() {
    if (busy) return;
    busy = true; notice("");
    const btn = $("weakBtn"); LuminaUI.setBusy(btn, true, "Analysing…");
    $("weakArea").innerHTML = `<div class="bubble ai"><div class="spinner" aria-label="Analysing"></div> Sending your learning summary to Gemini…</div>`;
    try {
      const data = await Lumina.apiAI("weak_topics", { stats: stats.summary });
      const result = unwrap(data);
      renderWeak(result);
      notice(`Analysis complete using Gemini${data.quota ? ` · ${data.quota.used_today}/${data.quota.daily_limit} AI calls today` : ""}.`, "ok");
    } catch (error) {
      $("weakArea").innerHTML = `<div class="bubble error">${esc(error.message || "Weak topic analysis failed.")}</div>`;
      notice(error.message || "Weak topic analysis failed.", "error");
    } finally { busy = false; LuminaUI.setBusy(btn, false); }
  }

  async function start() {
    ctx = await LuminaUI.boot("insights"); if (!ctx) return;
    const db = Lumina.client();
    const [at, pr, fc, pl, qz, nt, mm, mt] = await Promise.all([
      db.from("quiz_attempts").select("*").order("created_at", { ascending: false }),
      Lumina.getProgressMap().catch(() => ({})),
      db.from("flashcards").select("*").order("created_at", { ascending: false }),
      LucentPlanner(), db.from("quizzes").select("id"), db.from("notes").select("id"), db.from("mind_maps").select("id"), db.from("materials").select("id"),
    ]);
    for (const res of [at, fc, qz, nt, mm, mt]) if (res.error) Lumina.toast(Lumina.friendlyDbError(res.error), "error");
    stats.notes = nt.data || []; stats.maps = (mm.data || []).length; stats.materials = (mt.data || []).length;
    stats.summary = buildStats(at.data || [], pr, fc.data || [], pl, qz.data || []);
    $("weakBtn").addEventListener("click", analyse);
  }
  async function LucentPlanner() {
    const res = await Lumina.client().from("planner_items").select("*").order("date", { ascending: true });
    if (res.error) { Lumina.toast(Lumina.friendlyDbError(res.error), "error"); return []; }
    return res.data || [];
  }
  start().catch((error) => Lumina.showFatal(error));
})();
