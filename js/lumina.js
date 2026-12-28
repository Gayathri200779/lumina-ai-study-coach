/* Lumina AI Study Coach - shared frontend client (classic script, global Lumina) */
(function () {
  "use strict";

  const state = {
    ready: null,
    config: null,
    client: null,
    session: null,
    user: null,
    profile: null,
    schemaMissing: false,
    reminders: [],
  };

  const APP_NAV = [
    { id: "dashboard", href: "dashboard.html", label: "Dashboard", icon: "🏠" },
    { id: "notes", href: "my-notes.html", label: "Notes", icon: "📝" },
    { id: "subject", href: "subject.html", label: "Subjects", icon: "📘" },
    { id: "planner", href: "study-planner.html", label: "Planner", icon: "🗓️" },
    { id: "ai", href: "ai-study-assistant.html", label: "AI Coach", icon: "✨" },
    { id: "flashcards", href: "flashcards.html", label: "Flashcards", icon: "🃏" },
    { id: "quiz", href: "quiz.html", label: "Quiz", icon: "🧠" },
    { id: "mindmap", href: "mindmap.html", label: "Mind Maps", icon: "🕸️" },
    { id: "ask-notes", href: "ask-notes.html", label: "Ask Your Notes", icon: "📄" },
    { id: "insights", href: "insights.html", label: "Insights", icon: "📈" },
    { id: "reminders", href: "reminders.html", label: "Reminders", icon: "🔔" },
  ];

  function escapeHtml(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  function uid(prefix) {
    return (prefix || "id") + "-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8);
  }

  function todayISO() {
    const d = new Date();
    const p = (n) => String(n).padStart(2, "0");
    return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate());
  }

  function formatDate(value, opts) {
    if (!value) return "";
    const raw = String(value);
    const date = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? new Date(raw + "T00:00:00") : new Date(raw);
    if (isNaN(date.getTime())) return raw;
    return date.toLocaleDateString(undefined, opts || { month: "short", day: "numeric", year: "numeric" });
  }

  function daysUntil(value) {
    if (!value) return null;
    const raw = String(value);
    const date = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? new Date(raw + "T00:00:00") : new Date(raw);
    if (isNaN(date.getTime())) return null;
    return Math.ceil((date.getTime() - Date.now()) / 86400000);
  }

  function toast(message, type) {
    let wrap = document.querySelector(".lumina-toasts");
    if (!wrap) {
      wrap = document.createElement("div");
      wrap.className = "lumina-toasts";
      wrap.setAttribute("role", "status");
      wrap.setAttribute("aria-live", "polite");
      document.body.appendChild(wrap);
    }
    const el = document.createElement("div");
    el.className = "lumina-toast" + (type ? " " + type : "");
    el.textContent = message;
    wrap.appendChild(el);
    setTimeout(() => {
      el.style.opacity = "0";
      el.style.transition = "opacity .25s";
      setTimeout(() => el.remove(), 260);
    }, type === "error" ? 5200 : 3200);
  }

  function friendlyAuthError(error) {
    const msg = (error && error.message) || "";
    const lower = msg.toLowerCase();
    if (lower.includes("invalid login credentials")) return "Email or password is incorrect. Please check and try again.";
    if (lower.includes("email not confirmed")) return "Please verify your email first. Check your inbox for the confirmation link.";
    if (lower.includes("already registered") || lower.includes("already been registered")) return "An account with this email already exists. Try signing in or resetting your password.";
    if (lower.includes("password should be at least")) return "Password must be at least 8 characters (and meet the password policy).";
    if (lower.includes("unable to validate email") || lower.includes("invalid email")) return "Please enter a valid email address.";
    if (lower.includes("rate limit") || lower.includes("too many")) return "Too many attempts right now. Please wait a short while and try again.";
    if (lower.includes("signups not allowed") || lower.includes("signup is disabled")) return "New sign-ups are currently disabled in Supabase settings.";
    return msg || "Authentication failed. Please try again.";
  }

  function friendlyDbError(error) {
    if (!error) return "Something went wrong.";
    const msg = error.message || String(error);
    if (error.code === "42P01" || error.code === "PGRST205" || /relation .* does not exist|could not find the table|schema cache/i.test(msg)) {
      state.schemaMissing = true;
      return "The Lumina database tables are not set up in your Supabase project yet. Run sql/001_lumina_schema.sql in Supabase.";
    }
    if (error.code === "42501" || /row-level security/i.test(msg)) return "You do not have permission to access that data.";
    if (/duplicate key/i.test(msg)) return "That item already exists.";
    return msg;
  }

  async function init() {
    if (state.ready) return state.ready;
    state.ready = (async () => {
      const res = await fetch("/api/config", { headers: { Accept: "application/json" } });
      if (!res.ok) throw new Error("Could not load server configuration.");
      const cfg = await res.json();
      state.config = cfg;
      if (!cfg.supabaseUrl || !cfg.supabaseAnonKey) {
        throw new Error("Supabase is not configured for this deployment. Add SUPABASE_URL and SUPABASE_ANON_KEY in settings.");
      }
      if (!window.supabase || typeof window.supabase.createClient !== "function") {
        throw new Error("Supabase client library did not load.");
      }
      state.client = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true,
          storageKey: "lumina-auth-token",
          flowType: "implicit",
        },
      });
      return state;
    })();
    return state.ready;
  }

  function client() {
    return state.client;
  }

  function loginRedirect(next) {
    const target = next || (location.pathname.replace(/^\//, "") + location.search);
    location.replace("login.html?next=" + encodeURIComponent(target || "dashboard.html"));
  }

  function safeNext(fallback) {
    const params = new URLSearchParams(location.search);
    const next = params.get("next") || "";
    if (!next || /^[a-z]+:/i.test(next) || next.startsWith("//") || next.includes("\\")) return fallback || "dashboard.html";
    return next;
  }

  async function getSession(forceRefresh) {
    await init();
    if (forceRefresh) {
      const r = await state.client.auth.refreshSession();
      if (r.data && r.data.session) {
        state.session = r.data.session;
        state.user = r.data.session.user;
        return r.data.session;
      }
    }
    const { data, error } = await state.client.auth.getSession();
    if (error) throw error;
    state.session = data.session || null;
    state.user = state.session ? state.session.user : null;
    return state.session;
  }

  async function loadProfile(user) {
    const { data, error } = await state.client.from("profiles").select("*").eq("id", user.id).maybeSingle();
    if (error) {
      state.schemaMissing = /42P01|PGRST205|does not exist|schema cache/i.test(error.message || "");
      throw new Error(friendlyDbError(error));
    }
    if (data) return data;
    const fallback = {
      id: user.id,
      full_name: (user.user_metadata && user.user_metadata.full_name) || "",
      email: user.email || "",
      course: "",
      semester: "",
      subjects: [],
      goals: [],
      daily_study_minutes: 60,
      onboarding_complete: false,
    };
    const { data: created, error: insertError } = await state.client.from("profiles").insert(fallback).select().single();
    if (insertError) {
      if (/duplicate key/i.test(insertError.message || "")) {
        const again = await state.client.from("profiles").select("*").eq("id", user.id).maybeSingle();
        if (again.data) return again.data;
      }
      throw new Error(friendlyDbError(insertError));
    }
    return created;
  }

  async function requireAuth() {
    try {
      const session = await getSession();
      if (!session || !session.user) {
        sessionStorage.setItem("lumina_flash", "Please sign in to continue.");
        loginRedirect();
        const e = new Error("Redirecting to sign in");
        e.code = "AUTH_REDIRECT";
        throw e;
      }
      if (!session.user.email_confirmed_at && !session.user.confirmed_at) {
        await state.client.auth.signOut();
        location.replace("login.html?verify=1&next=" + encodeURIComponent(safeNext("dashboard.html")));
        const e = new Error("Email not verified");
        e.code = "AUTH_REDIRECT";
        throw e;
      }
      state.user = session.user;
      state.session = session;
      state.profile = await loadProfile(session.user);
      if (!state.profile.onboarding_complete && !/profile-setup\.html$/.test(location.pathname)) {
        sessionStorage.setItem("lumina_flash", "Please complete your profile to continue.");
        location.replace("profile-setup.html");
        const e = new Error("Redirecting to profile setup");
        e.code = "AUTH_REDIRECT";
        throw e;
      }
      return { user: state.user, session: state.session, profile: state.profile };
    } catch (error) {
      if (error && error.code === "AUTH_REDIRECT") throw error;
      const e = new Error(friendlyDbError(error));
      e.code = "AUTH_FAILED";
      throw e;
    }
  }

  /* Route a freshly signed-in user: complete profiles go to the app,
     incomplete ones must finish Profile Setup first. */
  async function routeAfterAuth(fallback) {
    try {
      const session = await getSession();
      if (!session || !session.user) return;
      if (!session.user.email_confirmed_at && !session.user.confirmed_at) return;
      const profile = await loadProfile(session.user).catch(() => null);
      if (!profile || !profile.onboarding_complete) {
        location.replace("profile-setup.html");
        return;
      }
      location.replace(fallback || "dashboard.html");
    } catch (e) { /* stay on the current page */ }
  }

  async function signOut() {
    try {
      await init();
      await state.client.auth.signOut();
    } catch (e) {
      /* ignore network errors on sign out and clear local session */
    }
    sessionStorage.setItem("lumina_flash", "You have been signed out.");
    location.replace("login.html");
  }

  async function authFetch(path, options) {
    await init();
    let session = await getSession();
    if (!session) {
      loginRedirect();
      const redirect = new Error("Please sign in again.");
      redirect.code = "AUTH_REDIRECT";
      throw redirect;
    }
    const make = (token) => {
      const opts = Object.assign({}, options || {});
      const headers = Object.assign({ Accept: "application/json" }, opts.headers || {});
      headers.Authorization = "Bearer " + token;
      if (opts.json !== undefined) {
        headers["Content-Type"] = "application/json";
        opts.body = JSON.stringify(opts.json);
      }
      if (opts.raw) {
        headers["Content-Type"] = opts.rawType || "application/octet-stream";
        opts.body = opts.raw;
      }
      delete opts.json;
      delete opts.raw;
      delete opts.rawType;
      if (!opts.method) opts.method = opts.body ? "POST" : "GET";
      opts.headers = headers;
      return fetch(path, opts);
    };
    let res = await make(session.access_token);
    if (res.status === 401) {
      const refreshed = await getSession(true);
      if (refreshed && refreshed.access_token) res = await make(refreshed.access_token);
    }
    let data = null;
    const text = await res.text();
    try { data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
    if (!res.ok) {
      const err = new Error((data && data.error) || "Request failed (" + res.status + ")");
      err.status = res.status;
      err.code = data && data.code;
      err.quota = data && data.quota;
      if (res.status === 401) {
        sessionStorage.setItem("lumina_flash", "Your session expired. Please sign in again.");
        loginRedirect();
        err.code = "AUTH_REDIRECT";
      }
      if (res.status === 429 || res.status === 403) toast(err.message, "warn");
      throw err;
    }
    return data;
  }

  function apiAI(type, payload) {
    return authFetch("/api/ai", { method: "POST", json: Object.assign({ type: type }, payload || {}) });
  }

  async function streamChat(payload, handlers) {
    await init();
    let session = await getSession();
    if (!session) { loginRedirect(); throw new Error("Session expired"); }
    let res = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "text/event-stream", Authorization: "Bearer " + session.access_token },
      body: JSON.stringify(payload || {}),
    });
    if (res.status === 401) {
      session = await getSession(true);
      if (session) {
        res = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "text/event-stream", Authorization: "Bearer " + session.access_token },
          body: JSON.stringify(payload || {}),
        });
      }
    }
    if (!res.ok) {
      let data = null;
      try { data = await res.json(); } catch (e) { /* ignore */ }
      const err = new Error((data && data.error) || "AI request failed.");
      err.status = res.status;
      throw err;
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let finished = false;
    while (!finished) {
      const chunk = await reader.read();
      if (chunk.done) break;
      buffer += decoder.decode(chunk.value, { stream: true });
      let idx;
      while ((idx = buffer.indexOf("\n\n")) >= 0) {
        const block = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 2);
        for (const line of block.split("\n")) {
          if (!line.startsWith("data:")) continue;
          const raw = line.slice(5).trim();
          if (!raw) continue;
          let msg = null;
          try { msg = JSON.parse(raw); } catch (e) { continue; }
          if (msg.error) {
            const err = new Error(msg.error);
            err.code = msg.code || "ai_failed";
            throw err;
          }
          if (msg.meta && handlers && handlers.onMeta) handlers.onMeta(msg.meta);
          if (msg.text && handlers && handlers.onText) handlers.onText(msg.text);
          if (msg.done) {
            finished = true;
            if (handlers && handlers.onDone) handlers.onDone(msg);
          }
        }
      }
    }
  }

  async function extractPdf(blob) {
    return authFetch("/api/extract", { method: "POST", raw: blob, rawType: "application/pdf" });
  }

  /* ------------------------- Profile & subjects ------------------------- */
  async function refreshProfile() {
    if (!state.user) await getSession();
    if (!state.user) return null;
    state.profile = await loadProfile(state.user);
    return state.profile;
  }

  async function saveProfile(patch) {
    if (!state.user) throw new Error("Not signed in.");
    const payload = Object.assign({}, patch, { updated_at: new Date().toISOString() });
    const { data, error } = await state.client.from("profiles").update(payload).eq("id", state.user.id).select().single();
    if (error) throw new Error(friendlyDbError(error));
    state.profile = data;
    return data;
  }

  async function getSubjectNames() {
    const fromProfile = Array.isArray(state.profile && state.profile.subjects) ? state.profile.subjects.filter(Boolean) : [];
    const { data, error } = await state.client.from("subjects").select("name").order("name");
    if (error) {
      if (/42P01|PGRST205/.test(error.message || "") || error.code === "42P01") return fromProfile;
      throw new Error(friendlyDbError(error));
    }
    const names = (data || []).map((s) => s.name).filter(Boolean);
    const merged = [...new Set([...fromProfile, ...names].map((s) => s.trim()).filter(Boolean))];
    merged.sort((a, b) => a.localeCompare(b));
    return merged;
  }

  async function addSubjects(names) {
    const clean = [...new Set((names || []).map((n) => String(n).trim()).filter(Boolean))];
    if (!clean.length) return [];
    const { error } = await state.client.from("subjects").upsert(
      clean.map((name) => ({ user_id: state.user.id, name: name })),
      { onConflict: "user_id,name", ignoreDuplicates: true }
    );
    if (error && !/duplicate/i.test(error.message)) throw new Error(friendlyDbError(error));
    const current = Array.isArray(state.profile && state.profile.subjects) ? state.profile.subjects : [];
    const merged = [...new Set([...current, ...clean].map((n) => String(n).trim()).filter(Boolean))];
    await saveProfile({ subjects: merged });
    return merged;
  }

  /* Remove a subject from the subjects table AND the profile's saved list. */
  async function removeSubject(name) {
    if (!state.user) throw new Error("Not signed in.");
    const clean = String(name || "").trim();
    if (!clean) return Array.isArray(state.profile && state.profile.subjects) ? state.profile.subjects : [];
    const { error } = await state.client.from("subjects").delete()
      .eq("user_id", state.user.id).eq("name", clean);
    if (error) throw new Error(friendlyDbError(error));
    const current = Array.isArray(state.profile && state.profile.subjects) ? state.profile.subjects : [];
    const merged = current.filter((n) => String(n).trim().toLowerCase() !== clean.toLowerCase());
    await saveProfile({ subjects: merged });
    return merged;
  }

  async function getProgressMap() {
    const { data, error } = await state.client.from("learning_progress").select("*");
    if (error) throw new Error(friendlyDbError(error));
    const map = {};
    (data || []).forEach((row) => { map[row.subject] = row; });
    return map;
  }

  async function saveProgress(subject, patch) {
    const row = Object.assign({ user_id: state.user.id, subject: subject, updated_at: new Date().toISOString() }, patch || {});
    const { data, error } = await state.client
      .from("learning_progress")
      .upsert(row, { onConflict: "user_id,subject" })
      .select()
      .single();
    if (error) throw new Error(friendlyDbError(error));
    return data;
  }

  /* ------------------------- Reminders ------------------------- */
  async function getReminders() {
    const { data, error } = await state.client.from("reminders").select("*").order("remind_at", { ascending: true });
    if (error) throw new Error(friendlyDbError(error));
    state.reminders = data || [];
    return state.reminders;
  }

  async function createReminder(reminder) {
    const payload = {
      user_id: state.user.id,
      title: reminder.title,
      subject: reminder.subject || "",
      message: reminder.message || "",
      remind_at: reminder.remind_at || new Date().toISOString(),
      kind: reminder.kind || "custom",
      source_key: reminder.source_key || null,
      dismissed: false,
    };
    let query = state.client.from("reminders");
    if (payload.source_key) {
      query = query.upsert(payload, { onConflict: "user_id,source_key" });
    } else {
      query = query.insert(payload);
    }
    const { data, error } = await query.select().single();
    if (error) throw new Error(friendlyDbError(error));
    await refreshReminderBadge();
    return data;
  }

  async function dismissReminder(id) {
    const { error } = await state.client.from("reminders").update({ dismissed: true }).eq("id", id);
    if (error) throw new Error(friendlyDbError(error));
    await refreshReminderBadge();
  }

  async function deleteReminder(id) {
    const { error } = await state.client.from("reminders").delete().eq("id", id);
    if (error) throw new Error(friendlyDbError(error));
    await refreshReminderBadge();
  }

  async function syncPlannerReminders() {
    if (!state.user) return { count: 0 };
    const { data: tasks, error } = await state.client
      .from("planner_items")
      .select("id,title,subject,date,description,completed")
      .not("date", "is", null);
    if (error) return { count: 0 };
    let count = 0;
    for (const task of tasks || []) {
      const sourceKey = "planner:" + task.id;
      if (task.completed) {
        await state.client.from("reminders").update({ dismissed: true }).eq("user_id", state.user.id).eq("source_key", sourceKey);
        continue;
      }
      const days = daysUntil(task.date);
      if (days == null || days < 0) continue;
      const remindAt = new Date(task.date + "T09:00:00");
      if (remindAt.getTime() < Date.now() - 86400000) continue;
      const { error: upsertError } = await state.client.from("reminders").upsert(
        {
          user_id: state.user.id,
          title: "Study: " + task.title,
          subject: task.subject || "",
          message: task.description || "Planned study activity from your planner.",
          remind_at: remindAt.toISOString(),
          kind: "planner",
          source_key: sourceKey,
          dismissed: false,
        },
        { onConflict: "user_id,source_key" }
      );
      if (!upsertError) count++;
    }
    await refreshReminderBadge();
    return { count: count };
  }

  async function syncRevisionReminders() {
    if (!state.user) return { count: 0 };
    const { data: cards, error } = await state.client.from("flashcards").select("id,subject,front,due_at");
    if (error) return { count: 0 };
    const dueBySubject = {};
    (cards || []).forEach((card) => {
      if (!card.due_at) return;
      if (new Date(card.due_at).getTime() <= Date.now() + 7 * 86400000) {
        const key = card.subject || "General";
        if (!dueBySubject[key]) dueBySubject[key] = { count: 0, facts: [] };
        dueBySubject[key].count++;
        if (dueBySubject[key].facts.length < 3) dueBySubject[key].facts.push(card.front);
      }
    });
    let count = 0;
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    tomorrow.setHours(9, 0, 0, 0);
    for (const [subject, info] of Object.entries(dueBySubject)) {
      const sourceKey = "revision:" + subject.toLowerCase();
      const { error: upErr } = await state.client.from("reminders").upsert(
        {
          user_id: state.user.id,
          title: "Revise " + subject + " flashcards (" + info.count + " due)",
          subject: subject,
          message: "Due cards: " + info.facts.join(" • "),
          remind_at: tomorrow.toISOString(),
          kind: "revision",
          source_key: sourceKey,
          dismissed: false,
        },
        { onConflict: "user_id,source_key" }
      );
      if (!upErr) count++;
    }
    await refreshReminderBadge();
    return { count: count };
  }

  async function refreshReminderBadge() {
    if (!state.user) return 0;
    const { data, error } = await state.client
      .from("reminders")
      .select("id,title,message,remind_at,subject,kind")
      .eq("dismissed", false)
      .lte("remind_at", new Date().toISOString());
    if (error) return 0;
    const due = data || [];
    document.querySelectorAll("#luminaBellDot").forEach((dot) => {
      dot.textContent = due.length > 99 ? "99+" : String(due.length);
      dot.classList.toggle("show", due.length > 0);
    });
    return due.length;
  }

  async function checkDueNotifications() {
    if (!state.user) return;
    const due = await getDueReminders();
    if (!due.length) return;
    const key = "lumina_notified_" + state.user.id;
    let seen = {};
    try { seen = JSON.parse(localStorage.getItem(key) || "{}"); } catch (e) { seen = {}; }
    for (const r of due) {
      const stamp = String(r.remind_at);
      if (seen[r.id] === stamp) continue;
      seen[r.id] = stamp;
      toast("🔔 " + r.title);
      if ("Notification" in window && Notification.permission === "granted") {
        try {
          new Notification(r.title, { body: r.message || "Lumina study reminder", icon: "favicon.ico" });
        } catch (e) { /* ignore */ }
      }
    }
    try { localStorage.setItem(key, JSON.stringify(seen)); } catch (e) { /* ignore */ }
  }

  async function getDueReminders() {
    const { data, error } = await state.client
      .from("reminders")
      .select("*")
      .eq("dismissed", false)
      .lte("remind_at", new Date().toISOString())
      .order("remind_at", { ascending: true });
    if (error) return [];
    return data || [];
  }

  /* ------------------------- Shell header ------------------------- */
  function mountShell(active) {
    if (!state.user) return;
    document.body.classList.add("lumina-app");
    let header = document.getElementById("appHeader");
    if (!header) {
      header = document.createElement("header");
      header.id = "appHeader";
      document.body.prepend(header);
    }
    const profile = state.profile || {};
    const name = profile.full_name || (state.user.user_metadata && state.user.user_metadata.full_name) || (state.user.email || "Student").split("@")[0];
    const initial = (name || "S").trim().charAt(0).toUpperCase();
    const navLinks = APP_NAV.map((item) =>
      `<a href="${item.href}" class="${item.id === active ? "active" : ""}" ${item.id === active ? 'aria-current="page"' : ""}><span aria-hidden="true">${item.icon}</span>${escapeHtml(item.label)}</a>`
    ).join("");
    header.innerHTML = `
      <div class="lumina-topbar">
        <a class="lumina-brand" href="dashboard.html"><span class="leaf" aria-hidden="true">🌿</span><span>Lumina</span></a>
        <nav class="lumina-nav" aria-label="Main navigation">${navLinks}</nav>
        <div class="lumina-user-area">
          <a class="lumina-bell" href="reminders.html" aria-label="Study reminders" title="Study reminders">🔔<span class="dot" id="luminaBellDot">0</span></a>
          <button class="lumina-avatar-btn" id="luminaUserBtn" type="button" aria-haspopup="menu" aria-expanded="false">
            <span class="lumina-avatar-circle" aria-hidden="true">${escapeHtml(initial)}</span>
            <span class="uname">${escapeHtml(name)}</span>
            <span aria-hidden="true">▾</span>
          </button>
          <div class="lumina-menu" id="luminaUserMenu" role="menu">
            <div class="who"><strong>${escapeHtml(name)}</strong><small>${escapeHtml(state.user.email || "")}</small></div>
            <a href="profile-setup.html" role="menuitem">⚙️ Profile &amp; subjects</a>
            <a href="insights.html" role="menuitem">📈 Learning insights</a>
            <a href="reminders.html" role="menuitem">🔔 Reminders</a>
            <button type="button" class="danger" id="luminaSignOut" role="menuitem">↩︎ Sign out</button>
          </div>
        </div>
      </div>`;
    const btn = header.querySelector("#luminaUserBtn");
    const menu = header.querySelector("#luminaUserMenu");
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const open = menu.classList.toggle("open");
      btn.setAttribute("aria-expanded", String(open));
    });
    document.addEventListener("click", (e) => {
      if (!menu.contains(e.target) && e.target !== btn) {
        menu.classList.remove("open");
        btn.setAttribute("aria-expanded", "false");
      }
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") { menu.classList.remove("open"); btn.setAttribute("aria-expanded", "false"); }
    });
    header.querySelector("#luminaSignOut").addEventListener("click", signOut);
    refreshReminderBadge().catch(() => {});
    checkDueNotifications().catch(() => {});
    setInterval(() => { refreshReminderBadge().catch(() => {}); checkDueNotifications().catch(() => {}); }, 60000);
  }

  function showFatal(error) {
    const message = (error && error.message) || "Could not load the application.";
    document.body.classList.add("lumina-app");
    let box = document.getElementById("luminaFatal");
    if (!box) {
      box = document.createElement("div");
      box.id = "luminaFatal";
      box.className = "notice error";
      box.style.maxWidth = "720px";
      box.style.margin = "24px auto";
      document.body.prepend(box);
    }
    box.textContent = message;
  }

  async function boot(active) {
    try {
      const ctx = await requireAuth();
      mountShell(active);
      if (state.schemaMissing) {
        const box = document.createElement("div");
        box.className = "notice warn";
        box.style.maxWidth = "1180px";
        box.style.margin = "14px auto 0";
        box.textContent = "Lumina's database tables are not set up yet. Ask the owner to run sql/001_lumina_schema.sql in Supabase.";
        const page = document.querySelector(".lumina-page");
        if (page) page.prepend(box);
      }
      return ctx;
    } catch (error) {
      if (error && error.code === "AUTH_REDIRECT") return null;
      showFatal(error);
      return null;
    }
  }

  /* ------------------------- Local (legacy) data detection ------------------------- */
  const LEGACY_KEYS = {
    profile: "luminaProfile",
    modes: "luminaProgressModes",
    units: "luminaSubjectUnits",
    planner: "luminaStudyPlannerItems",
    tasks: "luminaStudyPlannerTasks",
    events: "luminaStudyPlannerEvents",
    notes: "luminaNotes",
    questions: "luminaSubjectQuestions",
  };

  function readLocalJSON(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (raw == null) return fallback;
      const parsed = JSON.parse(raw);
      return parsed == null ? fallback : parsed;
    } catch (e) { return fallback; }
  }

  const KNOWN_DEMO_NOTES = [
    { title: "Neural Networks", content: "Neural networks use connected nodes arranged in layers." },
    { title: "Supervised Learning", content: "Supervised learning uses labelled training data." },
    { title: "Standard Deviation", content: "Standard deviation measures how spread out values are." },
    { title: "List Comprehensions", content: "List comprehensions provide a concise way to create lists." },
  ];

  function isLegacyDemoNote(note) {
    const id = String(note.id || "");
    if (/^demo-/i.test(id) || note.source === "demo") return true;
    const match = KNOWN_DEMO_NOTES.find((d) => d.title === note.title && String(note.content || "").trim().startsWith(d.content));
    return Boolean(match) && localStorage.getItem("luminaNotesLegacyImported") === "true";
  }

  function isLegacyDemoPlanner(item) {
    return /^demo-plan-/i.test(String(item.id || ""));
  }

  const DEMO_QUESTIONS = new Set([
    "Define Computer Vision and explain its applications.",
    "Explain the steps involved in digital image formation.",
    "What is Content-Based Image Retrieval (CBIR)?",
    "Define Artificial Intelligence.",
    "Explain the components of an expert system.",
    "Write the advantages and applications of AI.",
    "Explain conditional statements in Python.",
    "Differentiate between for and while loops.",
    "Define mean, median and mode with examples.",
    "Explain the difference between population and sample.",
  ]);

  function openLegacyDB() {
    return new Promise((resolve, reject) => {
      if (!("indexedDB" in window)) return resolve(null);
      let request;
      try { request = indexedDB.open("luminaSubjectMaterials", 1); } catch (e) { return resolve(null); }
      let created = false;
      request.onupgradeneeded = () => {
        created = true;
        try {
          if (!request.result.objectStoreNames.contains("files")) {
            request.result.createObjectStore("files", { keyPath: "id" });
          }
        } catch (e) { /* ignore */ }
      };
      request.onsuccess = () => {
        const db = request.result;
        if (created && !db.objectStoreNames.contains("files")) { db.close(); return resolve(null); }
        resolve(db);
      };
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    });
  }

  async function readLegacyMaterials() {
    const db = await openLegacyDB();
    if (!db) return [];
    return new Promise((resolve) => {
      try {
        const tx = db.transaction("files", "readonly");
        const req = tx.objectStore("files").getAll();
        req.onsuccess = () => {
          const files = Array.isArray(req.result) ? req.result : [];
          db.close();
          resolve(files.filter((f) => f && f.name).map((f) => {
            let blob = null;
            if (f.file instanceof Blob) blob = f.file;
            else if (f.blob instanceof Blob) blob = f.blob;
            else if (f.data instanceof Blob) blob = f.data;
            else if (f.content instanceof Blob) blob = f.content;
            return {
              id: String(f.id || uid("file")),
              subject: String(f.subject || "General").trim() || "General",
              name: String(f.name || "material"),
              mimeType: String(f.type || f.mimeType || (blob && blob.type) || "application/octet-stream"),
              size: Number(f.size || (blob && blob.size) || 0),
              createdAt: f.createdAt || new Date().toISOString(),
              blob: blob,
            };
          }));
        };
        req.onerror = () => { db.close(); resolve([]); };
      } catch (e) {
        try { db.close(); } catch (e2) { /* ignore */ }
        resolve([]);
      }
    });
  }

  async function detectLocalData() {
    const profileRaw = readLocalJSON(LEGACY_KEYS.profile, null);
    let profile = null;
    if (profileRaw && typeof profileRaw === "object" && !Array.isArray(profileRaw)) {
      if (String(profileRaw.fullName || "").trim() !== "Aarav Demo") {
        profile = {
          full_name: String(profileRaw.fullName || profileRaw.full_name || "").trim(),
          course: String(profileRaw.course || "").trim(),
          semester: String(profileRaw.semester || "").trim(),
          goals: Array.isArray(profileRaw.goals) ? profileRaw.goals.map(String) : [],
          daily_study_minutes: profileRaw.dailyStudyMinutes ? Number(profileRaw.dailyStudyMinutes) : undefined,
        };
      }
    }
    let rawNotes = readLocalJSON(LEGACY_KEYS.notes, []);
    if (!Array.isArray(rawNotes)) rawNotes = [];
    const notes = rawNotes
      .filter((n) => n && typeof n === "object" && typeof n.content === "string" && !isLegacyDemoNote(n))
      .map((n) => ({
        id: String(n.id || uid("note")),
        title: String(n.title || n.topic || "Untitled Note").trim() || "Untitled Note",
        subject: String(n.subject || n.subjectName || "General").trim() || "General",
        unit: String(n.unit || n.unitName || n.unitTitle || "").trim(),
        content: String(n.content || ""),
        source: ["manual", "ai-chat", "ai-summary"].includes(n.source) ? n.source : "manual",
        createdAt: n.createdAt || n.savedAt || new Date().toISOString(),
        updatedAt: n.updatedAt || n.savedAt || n.createdAt || new Date().toISOString(),
      }));

    let planner = readLocalJSON(LEGACY_KEYS.planner, null);
    if (!Array.isArray(planner)) {
      const tasks = readLocalJSON(LEGACY_KEYS.tasks, []);
      const events = readLocalJSON(LEGACY_KEYS.events, []);
      planner = [...(Array.isArray(tasks) ? tasks : []), ...(Array.isArray(events) ? events : [])];
    }
    planner = planner
      .filter((p) => p && typeof p === "object" && p.title && !isLegacyDemoPlanner(p))
      .map((p) => ({
        id: String(p.id || uid("plan")),
        title: String(p.title || "Study activity").trim(),
        category: String(p.category || p.type || "Study").trim() || "Study",
        subject: String(p.subject || "").trim(),
        date: /^\d{4}-\d{2}-\d{2}$/.test(String(p.date || "")) ? String(p.date) : "",
        description: String(p.description || ""),
        completed: Boolean(p.completed),
        createdAt: p.createdAt || new Date().toISOString(),
      }));

    const questionsRaw = readLocalJSON(LEGACY_KEYS.questions, {});
    const questions = [];
    if (questionsRaw && typeof questionsRaw === "object" && !Array.isArray(questionsRaw)) {
      for (const [subject, list] of Object.entries(questionsRaw)) {
        if (!Array.isArray(list)) continue;
        list.forEach((q) => {
          const text = String(q || "").trim();
          if (text && !DEMO_QUESTIONS.has(text)) questions.push({ subject: subject || "General", question: text, id: uid("q") });
        });
      }
    }

    const modesRaw = readLocalJSON(LEGACY_KEYS.modes, {});
    const unitsRaw = readLocalJSON(LEGACY_KEYS.units, {});
    const progress = [];
    const subjectsSeen = new Set();
    const addSubject = (s) => { const v = String(s || "").trim(); if (v) subjectsSeen.add(v); };
    if (profile && Array.isArray(profileRaw.subjects)) profileRaw.subjects.forEach(addSubject);
    notes.forEach((n) => addSubject(n.subject));
    planner.forEach((p) => addSubject(p.subject));
    questions.forEach((q) => addSubject(q.subject));
    const progressSubjects = new Set([
      ...Object.keys(modesRaw && typeof modesRaw === "object" ? modesRaw : {}),
      ...Object.keys(unitsRaw && typeof unitsRaw === "object" ? unitsRaw : {}),
    ]);
    progressSubjects.forEach(addSubject);
    progressSubjects.forEach((subject) => {
      const units = Array.isArray(unitsRaw && unitsRaw[subject]) ? unitsRaw[subject].map((u, i) => ({
        id: (u && u.id) || ("unit-" + i),
        title: String((u && u.title) || "").trim() || ("Unit " + (i + 1)),
        completed: Boolean(u && u.completed),
      })) : [];
      const mode = modesRaw && typeof modesRaw[subject] === "string" ? modesRaw[subject] : "";
      if (units.length || mode) progress.push({ subject: subject, units: units, modes: mode ? { mode: mode } : {} });
    });

    const materials = await readLegacyMaterials();
    materials.forEach((m) => addSubject(m.subject));

    const subjects = [...subjectsSeen].sort((a, b) => a.localeCompare(b));
    const counts = {
      profile: profile ? 1 : 0,
      subjects: subjects.length,
      notes: notes.length,
      planner: planner.length,
      questions: questions.length,
      progress: progress.length,
      materials: materials.length,
    };
    const total = Object.values(counts).reduce((a, b) => a + b, 0);
    return { profile: profile, subjects: subjects, notes: notes, planner: planner, questions: questions, progress: progress, materials: materials, counts: counts, total: total, rawProfileSubjects: profile && Array.isArray(profileRaw.subjects) ? profileRaw.subjects.map(String).filter(Boolean) : [] };
  }

  function sanitizeFilename(name) {
    return String(name || "file").replace(/[^a-zA-Z0-9._-]+/g, "_").slice(0, 120) || "file";
  }

  async function existingOriginKeys(table) {
    const { data, error } = await state.client.from(table).select("origin_key").not("origin_key", "is", null);
    if (error) throw new Error(friendlyDbError(error));
    return new Set((data || []).map((r) => r.origin_key));
  }

  async function importLocalData(data, options) {
    if (!state.user) throw new Error("Please sign in first.");
    const opts = options || {};
    const uidUser = state.user.id;
    const summary = { profile: 0, subjects: 0, notes: 0, planner: 0, questions: 0, progress: 0, materials: 0, skippedMaterials: 0, errors: [] };
    const selected = opts.groups || { profile: true, subjects: true, notes: true, planner: true, questions: true, progress: true, materials: true };

    try {
      if (selected.profile && data.profile && opts.includeProfile !== false) {
        const current = state.profile || {};
        const patch = {};
        if (!String(current.full_name || "").trim() && data.profile.full_name) patch.full_name = data.profile.full_name;
        if (!String(current.course || "").trim() && data.profile.course) patch.course = data.profile.course;
        if (!String(current.semester || "").trim() && data.profile.semester) patch.semester = data.profile.semester;
        if ((!Array.isArray(current.goals) || !current.goals.length) && data.profile.goals && data.profile.goals.length) patch.goals = data.profile.goals;
        if ((!current.daily_study_minutes || current.daily_study_minutes === 60) && data.profile.daily_study_minutes) patch.daily_study_minutes = Math.min(720, Math.max(5, data.profile.daily_study_minutes));
        if (Object.keys(patch).length) {
          await saveProfile(patch);
          summary.profile = 1;
        }
      }

      if (selected.subjects && data.subjects && data.subjects.length) {
        const before = await getSubjectNames();
        await addSubjects(data.subjects);
        const after = await getSubjectNames();
        summary.subjects = after.filter((n) => !before.includes(n)).length;
      }

      if (selected.notes && data.notes && data.notes.length) {
        const existing = await existingOriginKeys("notes");
        const rows = [];
        data.notes.forEach((n) => {
          const key = "legacy-note:" + n.id;
          if (existing.has(key)) { summary.skippedNotes = (summary.skippedNotes || 0) + 1; return; }
          rows.push({
            user_id: uidUser,
            title: n.title.slice(0, 300),
            subject: n.subject || "General",
            unit: n.unit || "",
            content: n.content || "",
            source: n.source === "ai-chat" || n.source === "ai-summary" ? n.source : "imported",
            origin_key: key,
            created_at: n.createdAt || new Date().toISOString(),
            updated_at: n.updatedAt || new Date().toISOString(),
          });
        });
        if (rows.length) {
          const { data: inserted, error } = await state.client.from("notes").insert(rows).select("id");
          if (error) throw new Error("Notes: " + friendlyDbError(error));
          summary.notes = (inserted || []).length;
        }
      }

      if (selected.planner && data.planner && data.planner.length) {
        const existing = await existingOriginKeys("planner_items");
        const rows = [];
        data.planner.forEach((p) => {
          const key = "legacy-planner:" + p.id;
          if (existing.has(key)) { summary.skippedPlanner = (summary.skippedPlanner || 0) + 1; return; }
          rows.push({
            user_id: uidUser,
            title: p.title.slice(0, 300),
            category: p.category || "Study",
            subject: p.subject || "",
            date: p.date || null,
            description: p.description || "",
            completed: Boolean(p.completed),
            origin_key: key,
            created_at: p.createdAt || new Date().toISOString(),
            updated_at: new Date().toISOString(),
          });
        });
        if (rows.length) {
          const { data: inserted, error } = await state.client.from("planner_items").insert(rows).select("id");
          if (error) throw new Error("Planner: " + friendlyDbError(error));
          summary.planner = (inserted || []).length;
        }
      }

      if (selected.questions && data.questions && data.questions.length) {
        const existing = await existingOriginKeys("important_questions");
        const rows = [];
        data.questions.forEach((q) => {
          const key = "legacy-question:" + q.id;
          if (existing.has(key)) { summary.skippedQuestions = (summary.skippedQuestions || 0) + 1; return; }
          rows.push({
            user_id: uidUser,
            subject: q.subject || "General",
            question: q.question.slice(0, 2000),
            origin_key: key,
          });
        });
        if (rows.length) {
          const { data: inserted, error } = await state.client.from("important_questions").insert(rows).select("id");
          if (error) throw new Error("Questions: " + friendlyDbError(error));
          summary.questions = (inserted || []).length;
        }
      }

      if (selected.progress && data.progress && data.progress.length) {
        for (const p of data.progress) {
          try {
            await saveProgress(p.subject, { units: p.units || [], modes: p.modes || {} });
            summary.progress++;
          } catch (err) { summary.errors.push("Progress (" + p.subject + "): " + err.message); }
        }
      }

      if (selected.materials && data.materials && data.materials.length) {
        for (const m of data.materials) {
          if (!m.blob) { summary.skippedMaterials++; continue; }
          const originKey = "legacy-material:" + m.id;
          try {
            const { data: existing, error: checkError } = await state.client
              .from("materials").select("id").eq("origin_key", originKey).maybeSingle();
            if (checkError) throw checkError;
            if (existing) { summary.skippedMaterials++; continue; }
            const path = uidUser + "/materials/" + Date.now() + "-" + sanitizeFilename(m.name);
            const { error: uploadError } = await state.client.storage
              .from("study-materials")
              .upload(path, m.blob, { contentType: m.mimeType || "application/octet-stream", upsert: false });
            if (uploadError) throw uploadError;
            let extracted = "", pages = 0;
            if (/\.pdf$/i.test(m.name) || m.mimeType === "application/pdf") {
              try {
                const res = await extractPdf(m.blob);
                extracted = String(res.text || "");
                pages = Number(res.page_count || 0);
              } catch (e) { /* extraction quota or parse failure: available later in Ask Your Notes */ }
            }
            const { error: rowError } = await state.client.from("materials").insert({
              user_id: uidUser,
              subject: m.subject || "General",
              name: m.name,
              mime_type: m.mimeType || "application/octet-stream",
              size_bytes: Math.min(10485760, Number(m.size || m.blob.size || 0)),
              storage_path: path,
              extracted_text: extracted,
              page_count: pages,
              origin_key: originKey,
            });
            if (rowError) {
              await state.client.storage.from("study-materials").remove([path]).catch(() => {});
              throw rowError;
            }
            summary.materials++;
          } catch (err) {
            summary.errors.push("Material (" + m.name + "): " + friendlyDbError(err));
          }
        }
      }
    } catch (error) {
      summary.errors.push(friendlyDbError(error));
    }

    // Local data is never deleted here. We only verify server-side counts.
    try {
      await refreshProfile();
      const { count } = await state.client.from("notes").select("id", { count: "exact", head: true });
      summary.verifiedNotes = count || 0;
    } catch (e) { /* verification optional */ }
    return summary;
  }

  /* ------------------------- Planner / notes convenience ------------------------- */
  async function loadNotes() {
    const { data, error } = await state.client.from("notes").select("*").order("updated_at", { ascending: false });
    if (error) throw new Error(friendlyDbError(error));
    return data || [];
  }

  async function loadPlannerItems() {
    const { data, error } = await state.client.from("planner_items").select("*").order("date", { ascending: true, nullsFirst: false });
    if (error) throw new Error(friendlyDbError(error));
    return data || [];
  }

  async function savePlannerItem(item) {
    const base = {
      user_id: state.user.id,
      title: item.title,
      category: item.category || "Study",
      subject: item.subject || "",
      date: item.date || null,
      description: item.description || "",
      completed: Boolean(item.completed),
      updated_at: new Date().toISOString(),
    };
    let result;
    if (item.id) {
      const { data, error } = await state.client.from("planner_items").update(base).eq("id", item.id).select().single();
      if (error) throw new Error(friendlyDbError(error));
      result = data;
    } else {
      const { data, error } = await state.client.from("planner_items").insert(base).select().single();
      if (error) throw new Error(friendlyDbError(error));
      result = data;
    }
    syncPlannerReminders().catch(() => {});
    return result;
  }

  async function loadMaterials() {
    const { data, error } = await state.client.from("materials").select("*").order("created_at", { ascending: false });
    if (error) throw new Error(friendlyDbError(error));
    return data || [];
  }

  window.Lumina = {
    init: init,
    client: client,
    state: state,
    user: () => state.user,
    profile: () => state.profile,
    config: () => state.config,
    requireAuth: requireAuth,
    routeAfterAuth: routeAfterAuth,
    boot: boot,
    safeNext: safeNext,
    loginRedirect: loginRedirect,
    friendlyAuthError: friendlyAuthError,
    friendlyDbError: friendlyDbError,
    signOut: signOut,
    authFetch: authFetch,
    apiAI: apiAI,
    streamChat: streamChat,
    extractPdf: extractPdf,
    escapeHtml: escapeHtml,
    uid: uid,
    toast: toast,
    todayISO: todayISO,
    formatDate: formatDate,
    daysUntil: daysUntil,
    refreshProfile: refreshProfile,
    saveProfile: saveProfile,
    getSubjectNames: getSubjectNames,
    addSubjects: addSubjects,
    removeSubject: removeSubject,
    getProgressMap: getProgressMap,
    saveProgress: saveProgress,
    getReminders: getReminders,
    getDueReminders: getDueReminders,
    createReminder: createReminder,
    dismissReminder: dismissReminder,
    deleteReminder: deleteReminder,
    syncPlannerReminders: syncPlannerReminders,
    syncRevisionReminders: syncRevisionReminders,
    refreshReminderBadge: refreshReminderBadge,
    checkDueNotifications: checkDueNotifications,
    detectLocalData: detectLocalData,
    importLocalData: importLocalData,
    loadNotes: loadNotes,
    loadPlannerItems: loadPlannerItems,
    savePlannerItem: savePlannerItem,
    loadMaterials: loadMaterials,
    showFatal: showFatal,
  };
})();
