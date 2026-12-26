/* Lumina shared page helpers: boot, migration review modal, safe markdown */
(function () {
  "use strict";

  function esc(value) {
    return Lumina.escapeHtml(value);
  }

  function md(text) {
    const safe = esc(String(text || ""));
    const lines = safe.split(/\r?\n/);
    let html = "";
    let inList = false;
    const inline = (s) =>
      s
        .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
        .replace(/`([^`]+)`/g, "<code>$1</code>");
    const closeList = () => { if (inList) { html += "</ul>"; inList = false; } };
    for (const raw of lines) {
      const line = raw.trim();
      if (!line) { closeList(); continue; }
      if (/^#{1,4}\s+/.test(line)) {
        closeList();
        const level = Math.min(4, line.match(/^#+/)[0].length);
        html += `<h${level + 1}>${inline(line.replace(/^#{1,4}\s+/, ""))}</h${level + 1}>`;
      } else if (/^[-*•]\s+/.test(line)) {
        if (!inList) { html += "<ul>"; inList = true; }
        html += `<li>${inline(line.replace(/^[-*•]\s+/, ""))}</li>`;
      } else if (/^\d+[.)]\s+/.test(line)) {
        if (!inList) { html += "<ul>"; inList = true; }
        html += `<li>${inline(line.replace(/^\d+[.)]\s+/, ""))}</li>`;
      } else {
        closeList();
        html += `<p>${inline(line)}</p>`;
      }
    }
    closeList();
    return html;
  }

  function localDate(iso) {
    if (!iso) return "";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso);
    return d.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
  }

  function localDateTime(iso) {
    if (!iso) return "";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso);
    return d.toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
  }

  function toDateInput(date) {
    const d = date instanceof Date ? date : new Date(date);
    if (Number.isNaN(d.getTime())) return "";
    const pad = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  function mondayOf(date) {
    const d = date instanceof Date ? new Date(date) : new Date(date || Date.now());
    const day = d.getDay() || 7;
    d.setDate(d.getDate() - day + 1);
    return toDateInput(d);
  }

  function subjectSelect(select, subjects, selected, placeholder) {
    if (!select) return;
    const first = placeholder === false ? "" : `<option value="">${esc(placeholder || "All subjects")}</option>`;
    select.innerHTML = first + subjects.map((s) => `<option value="${esc(s)}" ${s === selected ? "selected" : ""}>${esc(s)}</option>`).join("");
  }

  function showMigrationModal(data) {
    if (!data || !data.total) return;
    if (document.getElementById("migrationModal")) return;
    const c = data.counts || {};
    const rows = [
      ["profile", "Profile details", c.profile],
      ["subjects", "Subjects", c.subjects],
      ["notes", "Notes", c.notes],
      ["planner", "Planner activities", c.planner],
      ["questions", "Important questions", c.questions],
      ["progress", "Subject progress", c.progress],
      ["materials", "Uploaded study files", c.materials],
    ].filter((r) => r[2] > 0);
    const wrap = document.createElement("div");
    wrap.id = "migrationModal";
    wrap.className = "lumina-modal open";
    wrap.setAttribute("role", "dialog");
    wrap.setAttribute("aria-modal", "true");
    wrap.setAttribute("aria-labelledby", "migrationTitle");
    wrap.innerHTML = `
      <div class="migration-modal">
        <span class="eyebrow">Found on this device</span>
        <h2 id="migrationTitle">Bring your existing study data into Lumina?</h2>
        <p class="small muted">We found study information saved in this browser. Choose what to import into your private account. Nothing is deleted from this device, and duplicates are skipped automatically.</p>
        <div class="list-stack" style="margin:14px 0">
          ${rows.map((r) => `<label class="checkbox-row"><input type="checkbox" data-group="${r[0]}" checked/> <span><strong>${esc(r[1])}</strong> <span class="badge badge-soft">${r[2]}</span></span></label>`).join("")}
        </div>
        <div id="migrationStatus" class="notice" hidden></div>
        <div class="row-between" style="margin-top:16px;gap:10px;flex-wrap:wrap">
          <button type="button" class="btn btn-ghost" id="migrationSkip">Skip for now</button>
          <button type="button" class="btn btn-primary" id="migrationImport">Import selected</button>
        </div>
      </div>`;
    document.body.appendChild(wrap);
    const close = (remember) => {
      wrap.remove();
      if (remember) localStorage.setItem("luminaMigrationDismissed", "1");
    };
    wrap.querySelector("#migrationSkip").addEventListener("click", () => close(true));
    wrap.addEventListener("click", (e) => { if (e.target === wrap) close(false); });
    wrap.querySelector("#migrationImport").addEventListener("click", async () => {
      const status = wrap.querySelector("#migrationStatus");
      const groups = {};
      wrap.querySelectorAll("[data-group]").forEach((cb) => { groups[cb.dataset.group] = cb.checked; });
      if (!Object.values(groups).some(Boolean)) {
        status.hidden = false; status.className = "notice warn"; status.textContent = "Select at least one item to import.";
        return;
      }
      const btn = wrap.querySelector("#migrationImport");
      btn.disabled = true; btn.textContent = "Importing…";
      status.hidden = true;
      try {
        const summary = await Lumina.importLocalData(data, { groups: groups });
        const imported = ["profile", "subjects", "notes", "planner", "questions", "progress", "materials"].reduce((n, k) => n + (summary[k] || 0), 0);
        const errs = (summary.errors || []).slice(0, 4);
        status.hidden = false; status.className = errs.length ? "notice warn" : "notice ok";
        status.innerHTML = `<strong>${imported} item(s) imported.</strong> Duplicates were skipped. Your local copy is still intact on this device.${errs.length ? `<br>Some items could not be imported: ${esc(errs.join("; "))}` : ""}`;
        btn.textContent = "Done";
        setTimeout(() => close(true), 2200);
        document.dispatchEvent(new CustomEvent("lumina:migrated", { detail: summary }));
      } catch (error) {
        status.hidden = false; status.className = "notice error";
        status.textContent = error.message || "Import failed. Your local data is untouched; please try again.";
        btn.disabled = false; btn.textContent = "Try import again";
      }
    });
  }

  async function offerMigration(force) {
    if (localStorage.getItem("luminaMigrationDismissed") === "1" && !force) return null;
    try {
      const data = await Lumina.detectLocalData();
      if (data && data.total) showMigrationModal(data);
      return data;
    } catch (e) {
      return null;
    }
  }

  async function boot(active) {
    const ctx = await Lumina.boot(active);
    if (!ctx) return null;
    offerMigration().catch(() => {});
    return ctx;
  }

  function setBusy(btn, busy, busyLabel) {
    if (!btn) return;
    if (!btn.dataset.label) btn.dataset.label = btn.textContent;
    btn.disabled = Boolean(busy);
    btn.textContent = busy ? (busyLabel || "Working…") : btn.dataset.label;
  }

  function emptyHtml(icon, title, text, action) {
    return `<div class="empty-state"><div style="font-size:1.8rem" aria-hidden="true">${icon || "🌿"}</div><h3>${esc(title)}</h3><p class="small muted">${esc(text || "")}</p>${action || ""}</div>`;
  }

  function errorText(error) {
    return (error && (error.message || error.error)) || "Something went wrong. Please try again.";
  }

  window.LuminaUI = { esc, md, localDate, localDateTime, toDateInput, mondayOf, subjectSelect, offerMigration, showMigrationModal, boot, setBusy, emptyHtml, errorText };
})();
