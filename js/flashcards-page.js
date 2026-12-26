(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const esc = LuminaUI.esc;
  let ctx, cards = [], subjects = [], queue = [], current = null, flipped = false, busy = false;

  const unwrap = (data) => (data && data.result) || data || {};
  function notice(msg, type) {
    const b = $("fcNotice");
    if (!msg) { b.hidden = true; return; }
    b.hidden = false; b.className = "notice " + (type === "error" ? "error" : type === "warn" ? "warn" : "ok"); b.textContent = msg;
  }
  const dueCards = () => cards.filter((c) => !c.dismissed && new Date(c.due_at || Date.now()).getTime() <= Date.now());

  function render() {
    const due = dueCards();
    $("duePill").textContent = `${due.length} due`;
    $("fcCountPill").textContent = `${cards.length} ${cards.length === 1 ? "card" : "cards"}`;
    $("fcList").innerHTML = cards.length ? cards.map((c) => `<div class="list-item">
      <div class="grow"><strong>${esc(c.front)}</strong><div class="small muted">${esc(c.back)}</div><div class="small muted">${esc(c.subject || "General")}${c.topic ? " · " + esc(c.topic) : ""} · due ${LuminaUI.localDate(c.due_at)} · seen ${c.repetitions || 0}x</div></div>
      <button class="btn btn-sm btn-ghost" data-del="${esc(c.id)}" aria-label="Delete card">✕</button></div>`).join("") : `<div class="small muted">No saved cards.</div>`;
    rebuildQueue();
  }

  function rebuildQueue() {
    const filter = $("fcFilter").value;
    const src = filter === "due" ? dueCards() : cards.filter((c) => !c.dismissed);
    queue = src.slice();
    if (!queue.length) {
      $("fcEmpty").hidden = false;
      $("fcEmpty").querySelector("h3").textContent = cards.length ? "Nothing due right now 🎉" : "No cards yet";
      $("fcEmpty").querySelector("p").textContent = cards.length ? "Switch to All cards to revise ahead of schedule." : "Generate your first deck to start revising.";
      $("fcStudy").hidden = true;
      current = null;
      return;
    }
    $("fcEmpty").hidden = true;
    $("fcStudy").hidden = false;
    showCard(queue[0]);
  }

  function showCard(card) {
    current = card;
    flipped = false;
    $("fcCard").classList.remove("flipped");
    $("fcFront").textContent = card.front;
    $("fcBack").textContent = card.back;
    $("fcProgress").textContent = `${queue.length} left in this session`;
    $("fcMeta").textContent = `${card.subject || "General"}${card.topic ? " · " + card.topic : ""}`;
  }

  function flip() {
    if (!current) return;
    flipped = !flipped;
    $("fcCard").classList.toggle("flipped", flipped);
  }

  function schedule(card, rating) {
    const now = Date.now();
    let ease = Number(card.ease) || 2.5;
    let reps = Number(card.repetitions) || 0;
    let interval = Number(card.interval_days) || 0;
    let due;
    if (rating === "again") {
      reps = 0; ease = Math.max(1.3, ease - 0.2); interval = 0;
      due = new Date(now + 10 * 60 * 1000);
    } else if (rating === "good") {
      reps += 1;
      interval = reps === 1 ? 1 : Math.max(1, Math.round(Math.max(1, interval) * ease));
      due = new Date(now + interval * 86400000);
    } else {
      reps += 1; ease = Math.min(3.0, ease + 0.15);
      interval = reps === 1 ? 4 : Math.max(2, Math.round(Math.max(1, interval) * ease * 1.3));
      due = new Date(now + interval * 86400000);
    }
    return { ease: Number(ease.toFixed(2)), repetitions: reps, interval_days: interval, due_at: due.toISOString(), last_reviewed_at: new Date(now).toISOString() };
  }

  async function rate(rating) {
    if (!current || busy) return;
    if (!flipped) { flip(); return; }
    busy = true;
    const card = current;
    const patch = schedule(card, rating);
    try {
      const db = Lumina.client();
      const { error } = await db.from("flashcards").update(patch).eq("id", card.id);
      if (error) throw error;
      const rv = await db.from("flashcard_reviews").insert({ user_id: ctx.user.id, flashcard_id: card.id, rating, reviewed_at: new Date().toISOString() });
      if (rv.error) throw rv.error;
      Object.assign(card, patch);
      cards = cards.filter((c) => c.id !== card.id);
      cards.push(card);
      Lumina.toast(rating === "again" ? "Scheduled again in 10 minutes." : `Good — next review in ${patch.interval_days} day${patch.interval_days === 1 ? "" : "s"}.`, "ok");
      queue.shift();
      render();
    } catch (error) { Lumina.toast(Lumina.friendlyDbError(error), "error"); }
    finally { busy = false; }
  }

  async function generate() {
    if (busy) return;
    const subject = $("fcSubject").value || "General";
    const topic = $("fcTopic").value.trim();
    if (!subject) return notice("Choose a subject first.", "error");
    busy = true; notice("");
    const btn = $("genFcBtn"); LuminaUI.setBusy(btn, true, "Generating…");
    try {
      const data = await Lumina.apiAI("flashcards", { subject, topic, count: Number($("fcCount").value) || 8 });
      const result = unwrap(data);
      const raw = Array.isArray(result.cards) ? result.cards : Array.isArray(result.flashcards) ? result.flashcards : [];
      const clean = raw.map((c) => ({ front: String(c.front || c.question || "").slice(0, 1000), back: String(c.back || c.answer || "").slice(0, 2000) })).filter((c) => c.front && c.back).slice(0, 12);
      if (!clean.length) throw new Error("Gemini did not return usable flashcards. Please try again.");
      const now = new Date().toISOString();
      const rows = clean.map((c) => ({ user_id: ctx.user.id, subject, topic, front: c.front, back: c.back, repetitions: 0, interval_days: 0, ease: 2.5, due_at: now }));
      const { data: inserted, error } = await Lumina.client().from("flashcards").insert(rows).select();
      if (error) throw error;
      cards = [...(inserted || []), ...cards];
      $("fcFilter").value = "due";
      render();
      notice(`Generated ${clean.length} cards with Gemini and saved them to your account.`, "ok");
    } catch (error) { notice(error.message || "Could not generate flashcards.", "error"); }
    finally { busy = false; LuminaUI.setBusy(btn, false); }
  }

  async function start() {
    ctx = await LuminaUI.boot("flashcards");
    if (!ctx) return;
    subjects = await Lumina.getSubjectNames();
    if (!subjects.length) subjects = ["General"];
    $("fcSubject").innerHTML = subjects.map((s) => `<option value="${esc(s)}">${esc(s)}</option>`).join("");
    const q = new URLSearchParams(location.search);
    if (q.get("subject") && !subjects.includes(q.get("subject"))) { subjects.push(q.get("subject")); $("fcSubject").insertAdjacentHTML("beforeend", `<option value="${esc(q.get("subject"))}">${esc(q.get("subject"))}</option>`); }
    if (q.get("subject")) $("fcSubject").value = q.get("subject");
    const { data, error } = await Lumina.client().from("flashcards").select("*").order("created_at", { ascending: false });
    if (error) { Lumina.toast(Lumina.friendlyDbError(error), "error"); cards = []; } else cards = data || [];
    render();
    $("genFcBtn").addEventListener("click", generate);
    $("fcCard").addEventListener("click", flip);
    $("fcCard").addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); flip(); } });
    $("fcFilter").addEventListener("change", rebuildQueue);
    $("fcRatings").addEventListener("click", (e) => { const b = e.target.closest("[data-rate]"); if (b) rate(b.dataset.rate); });
    $("fcList").addEventListener("click", async (e) => {
      const d = e.target.closest("[data-del]"); if (!d) return;
      if (!confirm("Delete this flashcard?")) return;
      const { error: er } = await Lumina.client().from("flashcards").delete().eq("id", d.dataset.del);
      if (er) return Lumina.toast(Lumina.friendlyDbError(er), "error");
      cards = cards.filter((c) => c.id !== d.dataset.del); render();
    });
  }
  start().catch((error) => Lumina.showFatal(error));
})();
