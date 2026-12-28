(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const esc = LuminaUI.esc;
  const unwrap = (d) => (d && d.result) || d || {};
  let ctx, maps = [], subjects = [], current = null, busy = false;

  function notice(msg, type) {
    const b = $("mmNotice"); if (!msg) { b.hidden = true; return; }
    b.hidden = false; b.className = "notice " + (type === "error" ? "error" : type === "warn" ? "warn" : "ok"); b.textContent = msg;
  }
  function countNode(n) { return 1 + ((n && n.children) || []).reduce((s, c) => s + countNode(c), 0); }

  function nodeHtml(node, depth) {
    const kids = Array.isArray(node.children) ? node.children : [];
    return `<div class="mm-node"><div class="mm-card ${kids.length ? "toggle" : ""}" ${kids.length ? 'role="button" tabindex="0" aria-expanded="true"' : ""}>
      <strong>${esc(node.title)}</strong>${node.note ? `<div class="small muted">${esc(node.note)}</div>` : ""}${kids.length ? `<div class="small muted" style="margin-top:4px">${kids.length} branch${kids.length === 1 ? "" : "es"} · click to ${"collapse"}</div>` : ""}
      </div>${kids.length ? `<div class="mm-children">${kids.map((c) => nodeHtml(c, depth + 1)).join("")}</div>` : ""}</div>`;
  }

  function renderLists() {
    $("mmList").innerHTML = maps.length ? maps.map((m) => `<div class="list-item">
      <button class="link-btn grow" type="button" data-open-mm="${esc(m.id)}" style="text-align:left"><strong>${esc(m.title || "Mind map")}</strong><div class="small muted">${esc(m.subject || "General")} · ${LuminaUI.localDate(m.created_at)}</div></button>
      <button class="btn btn-sm btn-ghost" data-del-mm="${esc(m.id)}" aria-label="Delete map">✕</button></div>`).join("") : `<div class="small muted">No saved mind maps yet.</div>`;
  }

  function openMap(m) {
    current = m;
    $("mmTitle").textContent = m.title || "Mind map";
    const root = m.map || {};
    $("mmMeta").hidden = false;
    $("mmMeta").textContent = `${countNode(root)} nodes`;
    $("mmArea").innerHTML = nodeHtml(root, 0);
  }

  function toggleCard(card) {
    const kids = card.parentElement && card.parentElement.querySelector(":scope > .mm-children");
    if (!kids) return;
    const collapsed = kids.classList.toggle("collapsed");
    card.setAttribute("aria-expanded", String(!collapsed));
    const hint = card.querySelector("div.small.muted:last-child");
    if (hint) hint.textContent = `${kids.children.length} branch${kids.children.length === 1 ? "" : "es"} · click to ${collapsed ? "expand" : "collapse"}`;
  }

  async function generate() {
    if (busy) return;
    const subject = $("mmSubject").value || "General";
    const topic = $("mmTopic").value.trim();
    if (!topic) return notice("Enter a topic for the mind map.", "error");
    busy = true; notice("");
    const btn = $("genMmBtn"); LuminaUI.setBusy(btn, true, "Generating…");
    try {
      const data = await Lumina.apiAI("mindmap", { subject, topic });
      const result = unwrap(data);
      const root = result.map || result.root;
      if (!root || !root.title) throw new Error("Gemini did not return a usable mind map. Please try again.");
      const row = { user_id: ctx.user.id, subject, title: (result.title || root.title || topic).slice(0, 140), map: root };
      const { data: saved, error } = await Lumina.client().from("mind_maps").insert(row).select().single();
      if (error) throw error;
      maps.unshift(saved);
      renderLists(); openMap(saved);
      notice("Generated with Gemini and saved to your account.", "ok");
    } catch (error) { notice(error.message || "Could not generate mind map.", "error"); }
    finally { busy = false; LuminaUI.setBusy(btn, false); }
  }

  async function start() {
    ctx = await LuminaUI.boot("mindmap"); if (!ctx) return;
    subjects = await Lumina.getSubjectNames();
    if (!subjects.length) subjects = ["General"];
    const q = new URLSearchParams(location.search);
    if (q.get("subject") && !subjects.includes(q.get("subject"))) subjects.push(q.get("subject"));
    $("mmSubject").innerHTML = subjects.map((s) => `<option value="${esc(s)}">${esc(s)}</option>`).join("");
    if (q.get("subject")) $("mmSubject").value = q.get("subject");
    const { data, error } = await Lumina.client().from("mind_maps").select("*").order("created_at", { ascending: false });
    if (error) Lumina.toast(Lumina.friendlyDbError(error), "error"); else maps = data || [];
    renderLists();
    if (maps.length) openMap(maps[0]);
    $("genMmBtn").addEventListener("click", generate);
    $("mmArea").addEventListener("click", (e) => { const c = e.target.closest(".mm-card.toggle"); if (c) toggleCard(c); });
    $("mmArea").addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { const c = e.target.closest(".mm-card.toggle"); if (c) { e.preventDefault(); toggleCard(c); } } });
    $("mmList").addEventListener("click", async (e) => {
      const open = e.target.closest("[data-open-mm]");
      if (open) { const m = maps.find((x) => x.id === open.dataset.openMm); if (m) openMap(m); return; }
      const del = e.target.closest("[data-del-mm]"); if (!del) return;
      if (!confirm("Delete this mind map?")) return;
      const { error: er } = await Lumina.client().from("mind_maps").delete().eq("id", del.dataset.delMm);
      if (er) return Lumina.toast(Lumina.friendlyDbError(er), "error");
      maps = maps.filter((x) => x.id !== del.dataset.delMm); renderLists();
      if (current && current.id === del.dataset.delMm) { current = null; $("mmTitle").textContent = "Mind map"; $("mmMeta").hidden = true; $("mmArea").innerHTML = `<div class="empty-state"><span>🧠</span><h3>No mind map open</h3><p>Generate one or open a saved map.</p></div>`; }
    });
  }
  start().catch((error) => Lumina.showFatal(error));
})();
