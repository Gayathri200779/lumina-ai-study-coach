import test from "node:test";
import assert from "node:assert/strict";
import {
  createLuminaServer,
  normalizeAskNotes,
  normalizeFlashcards,
  normalizeMindMap,
  normalizeQuiz,
  normalizeStudyPlan,
  normalizeWeakTopics,
} from "../server.js";

test("flashcards reject empty output and trim unusable fields", () => {
  assert.throws(() => normalizeFlashcards({ cards: [{ front: "", back: "x" }] }, "Biology"), /usable flashcards/);
  const result = normalizeFlashcards({ title: " Cells ", cards: [{ front: " Q ", back: " A " }] }, "Biology");
  assert.equal(result.title, "Cells");
  assert.deepEqual(result.cards, [{ front: "Q", back: "A" }]);
});

test("quiz accepts letter and option-text answers and limits count", () => {
  const result = normalizeQuiz(
    {
      questions: [
        { question: "Q1", options: ["A1", "B1"], answer: "B", explanation: "Because." },
        { question: "Q2", options: ["A2", "B2"], correct_index: 0 },
        { question: "Broken", options: ["only one"], answer: "A" },
      ],
    },
    "Physics",
    2
  );
  assert.equal(result.questions.length, 2);
  assert.equal(result.questions[0].correct_index, 1);
  assert.equal(result.questions[1].correct_index, 0);
});

test("study plan sanitizes dates and minutes", () => {
  const result = normalizeStudyPlan(
    { summary: "Plan", items: [{ title: "Read", minutes: 5, date: "bad" }, { activity: "Practice", minutes: 900 }] },
    "2026-01-05"
  );
  assert.equal(result.items[0].date, "2026-01-05");
  assert.equal(result.items[0].minutes, 10);
  assert.equal(result.items[1].minutes, 480);
});

test("mind map returns a bounded tree with child nodes", () => {
  const result = normalizeMindMap(
    { title: "Map", map: { title: "Root", children: [{ name: "Child", summary: "Note", children: [] }] } },
    "Math"
  );
  assert.equal(result.title, "Map");
  assert.equal(result.map.title, "Root");
  assert.equal(result.map.children[0].title, "Child");
});

test("weak topics normalize priority and required fields", () => {
  const result = normalizeWeakTopics({
    weak_topics: [{ topic: "Fractions", priority: "urgent", activities: ["Practice 10 sums"] }, { topic: "" }],
    strengths: ["Algebra"],
  });
  assert.equal(result.weak_topics.length, 1);
  assert.equal(result.weak_topics[0].priority, "medium");
  assert.deepEqual(result.strengths, ["Algebra"]);
});

test("Ask Your Notes only cites uploaded materials", () => {
  const materials = [{ id: "m1", name: "biology.pdf" }];
  const result = normalizeAskNotes(
    { answer: "Cells are the unit of life.", sources: [{ name: "BIOLOGY.pdf", page: "4", quote: "cells" }, { name: "unknown.pdf" }] },
    materials
  );
  assert.equal(result.sources.length, 1);
  assert.equal(result.sources[0].material_id, "m1");
  assert.equal(result.sources[0].page, 4);
});

test("server exposes the public login shell and protects AI endpoints", async () => {
  const server = createLuminaServer({
    fetchImpl: async () => {
      throw new Error("No external request is expected without credentials.");
    },
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const page = await fetch(base + "/login.html");
    assert.equal(page.status, 200);
    assert.match(await page.text(), /Sign in/i);

    const config = await fetch(base + "/api/config");
    assert.equal(config.status, 503);
    assert.equal((await config.json()).code, "supabase_not_configured");

    const savedUrl = process.env.SUPABASE_URL;
    const savedKey = process.env.SUPABASE_ANON_KEY;
    const savedAiKey = process.env.LUMINA_API_KEY;
    process.env.SUPABASE_URL = "https://example.supabase.co";
    process.env.SUPABASE_ANON_KEY = "test-anon-key";
    process.env.LUMINA_API_KEY = "test-gemini-key";
    try {
      const chat = await fetch(base + "/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "explain", text: "Teach me cells" }),
      });
      assert.equal(chat.status, 401);
    } finally {
      if (savedUrl === undefined) delete process.env.SUPABASE_URL;
      else process.env.SUPABASE_URL = savedUrl;
      if (savedKey === undefined) delete process.env.SUPABASE_ANON_KEY;
      else process.env.SUPABASE_ANON_KEY = savedKey;
      if (savedAiKey === undefined) delete process.env.LUMINA_API_KEY;
      else process.env.LUMINA_API_KEY = savedAiKey;
    }
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
