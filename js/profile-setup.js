(function () {
  "use strict";
  let subjects = [];
  let profile = null;

  function status(message, type) {
    const box = document.getElementById("profileStatus");
    if (!box) return;
    if (!message) { box.hidden = true; return; }
    box.hidden = false;
    box.className = "notice " + (type === "error" ? "error" : type === "warn" ? "warn" : "ok");
    box.textContent = message;
  }

  function renderSubjects() {
    const wrap = document.getElementById("subjectChips");
    wrap.innerHTML = "";
    if (!subjects.length) {
      wrap.innerHTML = '<span class="muted small">No subjects yet. Add your current subjects above.</span>';
      return;
    }
    subjects.forEach((name, index) => {
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = "chip";
      chip.title = "Remove " + name;
      chip.textContent = name + "  ×";
      chip.addEventListener("click", () => {
        subjects.splice(index, 1);
        renderSubjects();
      });
      wrap.appendChild(chip);
    });
  }

  function addTypedSubject() {
    const input = document.getElementById("subjectInput");
    const value = input.value.trim();
    if (!value) return;
    if (subjects.some((s) => s.toLowerCase() === value.toLowerCase())) {
      Lumina.toast("That subject is already listed.", "warn");
      input.value = "";
      return;
    }
    subjects.push(value.slice(0, 120));
    input.value = "";
    renderSubjects();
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
    document.getElementById("addSubjectBtn").addEventListener("click", addTypedSubject);
    document.getElementById("subjectInput").addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === ",") { e.preventDefault(); addTypedSubject(); }
    });
    document.getElementById("signOutBtn").addEventListener("click", Lumina.signOut);

    fillForm(ctx.profile);

    let names = [];
    try { names = await Lumina.getSubjectNames(); } catch (e) { names = subjects; }
    const merged = [...new Set([...subjects, ...names])];
    if (merged.length !== subjects.length) { subjects = merged; renderSubjects(); }

    if (!ctx.profile.onboarding_complete && !ctx.profile.course) {
      status("Welcome to Lumina! Complete your profile so your dashboard can be personalised.", "warn");
    }

    document.getElementById("profileForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      addTypedSubject();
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
        const saved = await Lumina.saveProfile({
          full_name: fullName.slice(0, 120),
          course: course.slice(0, 160),
          semester: semester,
          subjects: subjects,
          goals: goals,
          daily_study_minutes: dailyMinutes,
          onboarding_complete: true,
        });
        await Lumina.addSubjects(subjects);
        fillForm(saved);
        status("Profile saved to your account. It will be available on every device you sign in from.", "ok");
        Lumina.toast("Profile saved");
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
