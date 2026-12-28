(function () {
  "use strict";
  let subjects = [];
  let profile = null;
  let editingIndex = -1;
  let saveTimer = null;

  function status(message, type) {
    const box = document.getElementById("profileStatus");
    if (!box) return;
    if (!message) { box.hidden = true; return; }
    box.hidden = false;
    box.className = "notice " + (type === "error" ? "error" : type === "warn" ? "warn" : "ok");
    box.textContent = message;
  }

  function persistSubjects() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(async () => {
      try {
        await Lumina.saveProfile({ subjects: subjects });
      } catch (error) {
        status(error.message || "Could not save subjects.", "error");
      }
    }, 350);
  }

  function renderSubjects() {
    const wrap = document.getElementById("subjectChips");
    wrap.innerHTML = "";
    if (!subjects.length) {
      const empty = document.createElement("span");
      empty.className = "muted small";
      empty.textContent = "No subjects yet. Type a subject above and press Add.";
      wrap.appendChild(empty);
      return;
    }
    subjects.forEach((name, index) => {
      const chip = document.createElement("span");
      chip.className = "subject-chip";

      const label = document.createElement("span");
      label.className = "chip-name";
      label.textContent = name;
      chip.appendChild(label);

      const editBtn = document.createElement("button");
      editBtn.type = "button";
      editBtn.setAttribute("aria-label", "Edit " + name);
      editBtn.title = "Edit subject";
      editBtn.textContent = "✎";
      editBtn.addEventListener("click", () => startEdit(index));
      chip.appendChild(editBtn);

      const removeBtn = document.createElement("button");
      removeBtn.type = "button";
      removeBtn.className = "chip-remove";
      removeBtn.setAttribute("aria-label", "Remove " + name);
      removeBtn.title = "Remove subject";
      removeBtn.textContent = "✕";
      removeBtn.addEventListener("click", () => removeSubjectAt(index));
      chip.appendChild(removeBtn);

      wrap.appendChild(chip);
    });
  }

  function resetSubjectEditor() {
    editingIndex = -1;
    const input = document.getElementById("subjectInput");
    const btn = document.getElementById("addSubjectBtn");
    input.value = "";
    btn.textContent = "Add subject";
  }

  function startEdit(index) {
    editingIndex = index;
    const input = document.getElementById("subjectInput");
    const btn = document.getElementById("addSubjectBtn");
    input.value = subjects[index];
    btn.textContent = "Update subject";
    input.focus();
  }

  function commitSubjectEditor() {
    const input = document.getElementById("subjectInput");
    const value = input.value.trim().slice(0, 120);
    if (!value) { resetSubjectEditor(); return; }
    if (editingIndex >= 0) {
      const duplicate = subjects.some((s, i) => i !== editingIndex && s.toLowerCase() === value.toLowerCase());
      if (duplicate) { Lumina.toast("That subject is already listed.", "warn"); return; }
      subjects[editingIndex] = value;
      resetSubjectEditor();
      renderSubjects();
      persistSubjects();
      return;
    }
    if (subjects.some((s) => s.toLowerCase() === value.toLowerCase())) {
      Lumina.toast("That subject is already listed.", "warn");
      input.value = "";
      return;
    }
    subjects.push(value);
    resetSubjectEditor();
    renderSubjects();
    persistSubjects();
  }

  async function removeSubjectAt(index) {
    const removed = subjects.splice(index, 1)[0];
    renderSubjects();
    try {
      subjects = await Lumina.removeSubject(removed);
      renderSubjects();
      Lumina.toast("Subject removed.", "ok");
    } catch (error) {
      subjects.splice(index, 0, removed);
      renderSubjects();
      status(error.message || "Could not remove the subject.", "error");
    }
  }

  function applyGoalsLimit() {
    const boxes = Array.from(document.querySelectorAll('input[name="goals"]'));
    const checked = boxes.filter((b) => b.checked).length;
    boxes.forEach((box) => {
      const disabled = checked >= 3 && !box.checked;
      box.disabled = disabled;
      const label = box.closest(".checkbox-row");
      if (label) label.style.opacity = disabled ? "0.5" : "1";
    });
  }

  function fillForm(p) {
    profile = p || {};
    document.getElementById("fullName").value = profile.full_name || "";
    document.getElementById("course").value = profile.course || "";
    document.getElementById("semester").value = String(profile.semester || "");
    document.getElementById("dailyMinutes").value = String(profile.daily_study_minutes || 60);
    document.getElementById("accountEmail").value = (Lumina.state.user && Lumina.state.user.email) || profile.email || "";
    document.getElementById("accountEmailSide").textContent = document.getElementById("accountEmail").value;
    subjects = Array.isArray(profile.subjects) ? profile.subjects.slice() : [];
    renderSubjects();
    const goals = Array.isArray(profile.goals) ? profile.goals : [];
    document.querySelectorAll('input[name="goals"]').forEach((box) => {
      box.checked = goals.includes(box.value);
    });
    applyGoalsLimit();
  }

  async function init() {
    const ctx = await Lumina.boot("profile");
    if (!ctx) return;
    document.querySelectorAll('input[name="goals"]').forEach((box) => box.addEventListener("change", applyGoalsLimit));
    document.getElementById("addSubjectBtn").addEventListener("click", commitSubjectEditor);
    const subjectInput = document.getElementById("subjectInput");
    subjectInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === ",") { e.preventDefault(); commitSubjectEditor(); }
      if (e.key === "Escape") { resetSubjectEditor(); }
    });
    document.getElementById("signOutBtn").addEventListener("click", Lumina.signOut);

    fillForm(ctx.profile);

    let names = [];
    try { names = await Lumina.getSubjectNames(); } catch (e) { names = subjects; }
    const merged = [...new Set([...subjects, ...names])];
    if (merged.length !== subjects.length) {
      subjects = merged;
      renderSubjects();
      persistSubjects();
    }

    if (!ctx.profile.onboarding_complete && !ctx.profile.course) {
      status("Welcome to Lumina! Add at least one subject, then save your profile to unlock your dashboard.", "warn");
    }

    document.getElementById("profileForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      commitSubjectEditor();
      const fullName = document.getElementById("fullName").value.trim();
      const course = document.getElementById("course").value.trim();
      const semester = document.getElementById("semester").value;
      const dailyMinutes = Math.min(720, Math.max(5, Number(document.getElementById("dailyMinutes").value) || 60));
      const goals = Array.from(document.querySelectorAll('input[name="goals"]:checked')).map((b) => b.value);
      if (!fullName) return status("Please enter your full name.", "error");
      if (!course) return status("Please enter your degree or course.", "error");
      if (!subjects.length) return status("Please add at least one subject.", "error");

      const button = document.getElementById("saveProfileBtn");
      button.disabled = true;
      button.textContent = "Saving…";
      status("", "");
      try {
        await Lumina.addSubjects(subjects);
        const saved = await Lumina.saveProfile({
          full_name: fullName.slice(0, 120),
          course: course.slice(0, 160),
          semester: semester,
          subjects: subjects,
          goals: goals,
          daily_study_minutes: dailyMinutes,
          onboarding_complete: true,
        });
        fillForm(saved);
        status("Profile saved to your account. It will be available on every device you sign in from.", "ok");
        Lumina.toast("Profile saved", "ok");
        setTimeout(() => { location.replace("dashboard.html"); }, 900);
      } catch (error) {
        status(error.message || "Could not save your profile.", "error");
      } finally {
        button.disabled = false;
        button.textContent = "Save profile";
      }
    });
  }

  document.addEventListener("DOMContentLoaded", init);
})();
