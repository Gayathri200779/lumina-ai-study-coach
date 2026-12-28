(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const esc = LuminaUI.esc;
  let ctx, reminders = [], subjects = [], timer = null;
  const sent = new Set();

  function notice(msg, type) {
    const b = $("rmNotice"); if (!msg) { b.hidden = true; return; }
    b.hidden = false; b.className = "notice " + (type === "error" ? "error" : type === "warn" ? "warn" : "ok"); b.textContent = msg;
  }

  function render() {
    const now = Date.now();
    const due = reminders.filter((r) => !r.dismissed && new Date(r.remind_at).getTime() <= now);
    $("rmDuePill").textContent = `${due.length} due`;
    const visible = reminders.filter((r) => !r.dismissed);
    $("rmList").innerHTML = visible.length ? visible.map((r) => {
      const isDue = new Date(r.remind_at).getTime() <= now;
      return `<div class="list-item">
        <div class="grow"><strong>${esc(r.title)}</strong>
          <div class="small muted">${esc(r.subject || "General")} · ${LuminaUI.localDateTime(r.remind_at)} · ${esc(r.kind || "custom")}</div>
          ${r.message ? `<div class="small muted">${esc(r.message)}</div>` : ""}</div>
        <span class="badge ${isDue ? "badge-warn" : "badge-soft"}">${isDue ? "Due now" : "Upcoming"}</span>
        <div class="row-end" style="gap:6px"><button class="btn btn-sm btn-soft" data-dismiss="${esc(r.id)}" type="button">Dismiss</button><button class="btn btn-sm btn-ghost" data-del-rm="${esc(r.id)}" aria-label="Delete reminder" type="button">✕</button></div></div>`;
    }).join("") : `<div class="small muted">No reminders yet. Add one above, or sync from your planner and flashcards.</div>`;
    maybeNotify(due);
  }

  function maybeNotify(due) {
    if (!("Notification" in window) || Notification.permission !== "granted") return;
    due.forEach((r) => {
      if (sent.has(r.id)) return;
      sent.add(r.id);
      try {
        const n = new Notification("Lumina reminder · " + r.title, { body: `${r.subject ? r.subject + " — " : ""}${r.message || "Time to study and revise."}`, tag: "lumina-reminder-" + r.id });
        n.onclick = () => { window.focus(); n.close(); };
      } catch (e) { /* browser may block notifications on insecure origins */ }
    });
  }

  async function reload() {
    try { reminders = await Lumina.getReminders(); render(); }
    catch (error) { Lumina.toast(Lumina.friendlyDbError(error), "error"); }
  }

  async function addReminder() {
    const title = $("rmTitle").value.trim();
    const when = $("rmWhen").value;
    if (!title) return notice("Add a title for the reminder.", "error");
    if (!when) return notice("Choose a date and time for the reminder.", "error");
    const date = new Date(when);
    if (Number.isNaN(date.getTime())) return notice("That date and time is not valid.", "error");
    const btn = $("rmAddBtn"); LuminaUI.setBusy(btn, true, "Saving…");
    try {
      await Lumina.createReminder({ title, subject: $("rmSubject").value || "", message: $("rmMessage").value.trim(), remind_at: date.toISOString(), kind: "custom" });
      $("rmTitle").value = ""; $("rmMessage").value = ""; $("rmWhen").value = "";
      notice("Reminder saved to your account.", "ok");
      await reload();
    } catch (error) { notice(error.message || "Could not save reminder.", "error"); }
    finally { LuminaUI.setBusy(btn, false); }
  }

  async function start() {
    ctx = await LuminaUI.boot("reminders"); if (!ctx) return;
    subjects = await Lumina.getSubjectNames();
    $("rmSubject").innerHTML = `<option value="">General</option>` + subjects.map((s) => `<option value="${esc(s)}">${esc(s)}</option>`).join("");
    const pad = (n) => String(n).padStart(2, "0");
    const d = new Date(Date.now() + 60 * 60 * 1000);
    $("rmWhen").value = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;

    await reload();
    if ("Notification" in window && Notification.permission === "granted") $("rmPermission").textContent = "Browser notifications enabled ✓";
    $("rmAddBtn").addEventListener("click", addReminder);
    $("rmPermission").addEventListener("click", async () => {
      if (!("Notification" in window)) return notice("This browser does not support notifications.", "warn");
      const p = await Notification.requestPermission();
      $("rmPermission").textContent = p === "granted" ? "Browser notifications enabled ✓" : "Enable browser notifications";
      notice(p === "granted" ? "Browser notifications enabled for this browser." : "Notifications were not enabled. In-app reminders still work.", p === "granted" ? "ok" : "warn");
    });
    $("rmTest").addEventListener("click", () => {
      if (!("Notification" in window) || Notification.permission !== "granted") return notice("Enable browser notifications first.", "warn");
      try { new Notification("Lumina reminder test", { body: "Browser notifications are working." }); notice("Test notification sent.", "ok"); }
      catch (e) { notice("The browser blocked the test notification.", "warn"); }
    });
    $("rmSyncPlan").addEventListener("click", async (e) => {
      const b = e.currentTarget; LuminaUI.setBusy(b, true, "Syncing…");
      try { const res = await Lumina.syncPlannerReminders(); notice(`Planner reminders synced (${res.count || 0}).`, "ok"); await reload(); }
      catch (error) { notice(error.message || "Sync failed.", "error"); }
      finally { LuminaUI.setBusy(b, false); }
    });
    $("rmSyncRev").addEventListener("click", async (e) => {
      const b = e.currentTarget; LuminaUI.setBusy(b, true, "Syncing…");
      try { const res = await Lumina.syncRevisionReminders(); notice(`Revision reminders synced (${res.count || 0}).`, "ok"); await reload(); }
      catch (error) { notice(error.message || "Sync failed.", "error"); }
      finally { LuminaUI.setBusy(b, false); }
    });
    $("rmList").addEventListener("click", async (e) => {
      const dis = e.target.closest("[data-dismiss]");
      if (dis) {
        try { await Lumina.dismissReminder(dis.dataset.dismiss); await reload(); }
        catch (error) { Lumina.toast(Lumina.friendlyDbError(error), "error"); }
        return;
      }
      const del = e.target.closest("[data-del-rm]");
      if (!del) return;
      if (!confirm("Delete this reminder?")) return;
      try { await Lumina.deleteReminder(del.dataset.delRm); await reload(); }
      catch (error) { Lumina.toast(Lumina.friendlyDbError(error), "error"); }
    });
    timer = setInterval(reload, 60000);
    window.addEventListener("beforeunload", () => clearInterval(timer));
  }
  start().catch((error) => Lumina.showFatal(error));
})();
