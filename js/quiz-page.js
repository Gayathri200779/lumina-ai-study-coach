(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const esc = LuminaUI.esc;
  const unwrap = (data) => (data && data.result) || data || {};
  let ctx, quizzes = [], attempts = [], subjects = [], active = null, submitted = false, busy = false;

  function notice(msg, type) {
    const b = $("quizNotice");
    if (!msg) { b.hidden = true; return; }
    b.hidden = false; b.className = "notice " + (type === "error" ? "error" : type === "warn" ? "warn" : "ok"); b.textContent = msg;
  }

  function renderLists() {
    $("quizList").innerHTML = quizzes.length ? quizzes.map((q) => `<div class="list-item">
      <div class="grow"><strong>${esc(q.title || "Quiz")}</strong><div class="small muted">${esc(q.subject || "General")}${q.topic ? " · " + esc(q.topic) : ""} · ${(q.questions || []).length} questions · ${LuminaUI.localDate(q.created_at)}</div></div>
      <div class="row-end" style="gap:6px"><button class="btn btn-sm btn-primary" data-open-quiz="${esc(q.id)}">Start</button><button class="btn btn-sm btn-ghost" data-del-quiz="${esc(q.id)}" aria-label="Delete quiz">✕</button></div></div>`).join("") : `<div class="small muted">No saved quizzes yet.</div>`;
    $("attemptList").innerHTML = attempts.length ? attempts.slice(0, 10).map((a) => `<div class="list-item"><div class="grow"><strong>${esc(a.topic || a.subject || "Quiz attempt")}</strong><div class="small muted">${esc(a.subject || "General")} · ${LuminaUI.localDateTime(a.created_at)}</div></div><span class="badge ${Number(a.score) >= 70 ? "badge-ok" : Number(a.score) >= 40 ? "badge-soft" : "badge-warn"}">${a.correct_count}/${a.total_count} · ${Math.round(Number(a.score) || 0)}%</span></div>`).join("") : `<div class="small muted">No attempts yet. Your scores will appear here.</div>`;
  }

  function openQuiz(quiz) {
    active = quiz; submitted = false;
    $("quizTitle").textContent = quiz.title || `Quiz · ${quiz.topic || quiz.subject || "Study"}`;
    const qs = Array.isArray(quiz.questions) ? quiz.questions : [];
    $("quizBadge").hidden = false;
    $("quizBadge").textContent = `${qs.length} questions`;
    $("quizArea").innerHTML = `<form id="quizForm">${qs.map((q, i) => `<fieldset class="bento-card" style="margin-top:12px;padding:14px">
      <legend class="small muted">Question ${i + 1}</legend><h3 style="margin:4px 0 10px">${esc(q.question)}</h3>
      ${(q.options || []).map((opt, j) => `<label class="checkbox-row" style="padding:6px 0"><input type="radio" name="q${i}" value="${j}"/><span>${esc(opt)}</span></label>`).join("")}
      <div class="notice hidden" data-explain="${i}" style="margin-top:8px"></div></fieldset>`).join("")}
      <div class="row-end" style="margin-top:12px"><button class="btn btn-primary" type="submit" id="submitQuizBtn">Submit answers</button></div></form>`;
    $("quizForm").addEventListener("submit", (e) => { e.preventDefault(); submitQuiz(); });
  }

  async function submitQuiz() {
    if (!active || submitted) return;
    const qs = active.questions || [];
    const answers = [];
    let correct = 0;
    for (let i = 0; i < qs.length; i++) {
      const picked = $("quizForm").querySelector(`input[name="q${i}"]:checked`);
      const chosen = picked ? Number(picked.value) : -1;
      const right = Number(qs[i].correctIndex ?? qs[i].answer ?? 0);
      const ok = chosen === right;
      if (ok) correct++;
      answers.push({ question: qs[i].question, chosen, correctIndex: right, correct: ok });
      const box = $("quizForm").querySelector(`[data-explain="${i}"]`);
      box.hidden = false;
      box.className = "notice " + (ok ? "ok" : "error");
      box.innerHTML = `<strong>${ok ? "Correct" : "Not quite"}</strong> — correct answer: <strong>${esc((qs[i].options || [])[right] || "")}</strong>. ${esc(qs[i].explanation || "")}`;
    }
    submitted = true;
    const score = qs.length ? (correct / qs.length) * 100 : 0;
    $("quizBadge").textContent = `Score: ${correct}/${qs.length} (${Math.round(score)}%)`;
    const btn = $("submitQuizBtn");
    if (btn) { btn.disabled = true; btn.textContent = "Answers graded"; }
    try {
      const row = { user_id: ctx.user.id, quiz_id: active.id, subject: active.subject || "General", topic: active.topic || active.title || "", correct_count: correct, total_count: qs.length, score, answers };
      const { data, error } = await Lumina.client().from("quiz_attempts").insert(row).select().single();
      if (error) throw error;
      attempts.unshift(data);
      renderLists();
      Lumina.toast(`Score saved: ${correct}/${qs.length}.`, "ok");
    } catch (error) { Lumina.toast(Lumina.friendlyDbError(error), "error"); }
  }

  async function generate() {
    if (busy) return;
    const subject = $("qSubject").value || "General";
    const topic = $("qTopic").value.trim();
    busy = true; notice("");
    const btn = $("genQuizBtn"); LuminaUI.setBusy(btn, true, "Generating…");
    try {
      const data = await Lumina.apiAI("quiz", { subject, topic, count: Number($("qCount").value) || 5 });
      const result = unwrap(data);
      const raw = Array.isArray(result.questions) ? result.questions : Array.isArray(result.quiz) ? result.quiz : [];
      const qs = raw.map((q) => {
        const options = Array.isArray(q.options) ? q.options.map((o) => String(o).slice(0, 500)) : [];
        let idx = Number(q.correctIndex ?? q.answerIndex ?? q.correct_index);
        if (!Number.isInteger(idx)) {
          const letter = String(q.answer || q.correct || "").trim();
          idx = "ABCD".indexOf(letter.slice(0, 1).toUpperCase());
        }
        if (!Number.isInteger(idx) || idx < 0 || idx >= options.length) idx = options.findIndex((o) => o === String(q.answer || q.correct || ""));
        return { question: String(q.question || "").slice(0, 1000), options: options.slice(0, 6), correctIndex: idx >= 0 ? idx : 0, explanation: String(q.explanation || "").slice(0, 1500) };
      }).filter((q) => q.question && q.options.length >= 2).slice(0, 10);
      if (!qs.length) throw new Error("Gemini did not return usable quiz questions. Please try again.");
      const row = { user_id: ctx.user.id, subject, topic, title: `${topic || subject} quiz`, questions: qs };
      const { data: saved, error } = await Lumina.client().from("quizzes").insert(row).select().single();
      if (error) throw error;
      quizzes.unshift(saved);
      renderLists(); openQuiz(saved);
      notice(`Generated ${qs.length} questions with Gemini and saved the quiz.`, "ok");
    } catch (error) { notice(error.message || "Could not generate quiz.", "error"); }
    finally { busy = false; LuminaUI.setBusy(btn, false); }
  }

  async function start() {
    ctx = await LuminaUI.boot("quiz");
    if (!ctx) return;
    subjects = await Lumina.getSubjectNames();
    if (!subjects.length) subjects = ["General"];
    const q = new URLSearchParams(location.search);
    if (q.get("subject") && !subjects.includes(q.get("subject"))) subjects.push(q.get("subject"));
    $("qSubject").innerHTML = subjects.map((s) => `<option value="${esc(s)}">${esc(s)}</option>`).join("");
    if (q.get("subject")) $("qSubject").value = q.get("subject");
    const db = Lumina.client();
    const [qz, at] = await Promise.all([
      db.from("quizzes").select("*").order("created_at", { ascending: false }),
      db.from("quiz_attempts").select("*").order("created_at", { ascending: false }),
    ]);
    if (qz.error) Lumina.toast(Lumina.friendlyDbError(qz.error), "error"); else quizzes = qz.data || [];
    if (at.error) Lumina.toast(Lumina.friendlyDbError(at.error), "error"); else attempts = at.data || [];
    renderLists();
    $("genQuizBtn").addEventListener("click", generate);
    $("quizList").addEventListener("click", async (e) => {
      const open = e.target.closest("[data-open-quiz]");
      if (open) { const quiz = quizzes.find((x) => x.id === open.dataset.openQuiz); if (quiz) openQuiz(quiz); return; }
      const del = e.target.closest("[data-del-quiz]");
      if (!del) return;
      if (!confirm("Delete this quiz? Saved attempts remain in your history.")) return;
      const { error } = await db.from("quizzes").delete().eq("id", del.dataset.delQuiz);
      if (error) return Lumina.toast(Lumina.friendlyDbError(error), "error");
      quizzes = quizzes.filter((x) => x.id !== del.dataset.delQuiz);
      if (active && active.id === del.dataset.delQuiz) { active = null; $("quizArea").innerHTML = `<div class="empty-state"><span>📝</span><h3>No quiz open</h3><p>Pick another saved quiz.</p></div>`; $("quizBadge").hidden = true; }
      renderLists();
    });
  }
  start().catch((error) => Lumina.showFatal(error));
})();
