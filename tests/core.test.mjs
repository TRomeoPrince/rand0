import test from "node:test";
import assert from "node:assert/strict";
import {
  CATEGORIES, STARTER_MEMORIES, DEFAULT_LETTER, freshArchive, normalizeArchive,
  newMemory, validDate, starPosition, escapeHtml, selectNext, cleanText, MAX_MEMORIES
} from "../core.mjs";

test("a new universe has clearly marked prompts, not invented memories", () => {
  const a = freshArchive();
  assert.equal(a.version, 1);
  assert.equal(a.letter, DEFAULT_LETTER);
  assert.ok(a.memories.length >= 3);
  assert.ok(a.memories.every(x => x.starter === true));
  a.memories[0].title = "Changed";
  assert.notEqual(freshArchive().memories[0].title, "Changed");
  assert.equal(STARTER_MEMORIES.length, a.memories.length);
});

test("archive validation rejects incompatible formats and input shapes", () => {
  assert.throws(() => normalizeArchive(null), /version 1/);
  assert.throws(() => normalizeArchive({ version: 2, memories: [] }), /version 1/);
  assert.throws(() => normalizeArchive({ version: 1, memories: "fake" }), /version 1/);
  assert.throws(() => normalizeArchive({ version: 1, memories: Array(10001).fill({}) }), /too large/);
});

test("normalize archive clamps values and removes malformed records", () => {
  const result = normalizeArchive({
    version: 1, to: "a".repeat(200), from: "Someone", letter: "Personal", theme: "surprise",
    memories: [
      { id:"one", title:"  Joy!  ", note:" an honest little thing ", category:"joy", date:"2026-02-29" },
      { id:"two", title:"", note:"missing title" },
      { id:"three", title:"Clean", note:"n".repeat(1300), category:"hacker", date:"2024-02-29" }
    ]
  });
  assert.equal(result.memories.length, 2);
  assert.equal(result.memories[0].title, "Joy!");
  assert.equal(result.memories[0].date, "");
  assert.equal(result.memories[1].date, "2024-02-29");
  assert.equal(result.memories[1].note.length, 1200);
  assert.equal(result.memories[1].category, "joy");
  assert.equal(result.to.length, 55);
  assert.equal(result.theme, "night");
});

test("untrusted HTML is escaped for both memories and standalone export", () => {
  assert.equal(escapeHtml('<img src="x" onerror=\'run()\'>&'), '&lt;img src=&quot;x&quot; onerror=&#39;run()&#39;&gt;&amp;');
  assert.equal(cleanText("<script>alert(1)</script>", 10), "<script>al");
});

test("new memories validate category, date, and required fields", () => {
  const memory = newMemory({ title:"  My morning  ", note:"  Good coffee ", category:"joy", date:"2026-12-01" });
  assert.ok(memory.id);
  assert.equal(memory.title, "My morning");
  assert.equal(memory.note, "Good coffee");
  assert.equal(memory.date, "2026-12-01");
  assert.equal(memory.starter, false);
  assert.ok(CATEGORIES.includes(memory.category));
  assert.throws(() => newMemory({ title:" ", note:"something" }), /needed/);
  assert.equal(newMemory({ title:"T", note:"N", category:"nope" }).category, "joy");
});

test("dates reject impossible dates and malformed strings", () => {
  assert.equal(validDate("2024-02-29"), "2024-02-29");
  assert.equal(validDate("2025-02-29"), "");
  assert.equal(validDate("2026-13-01"), "");
  assert.equal(validDate("2026-12-01T00:00:00Z"), "");
  assert.equal(validDate("__proto__"), "");
});

test("constellation positions stay within the sky for all supported stars", () => {
  for (let i = 0; i < MAX_MEMORIES; i++) {
    const position = starPosition(i);
    assert.ok(position.x >= 0 && position.x <= 100, "x " + i);
    assert.ok(position.y >= 0 && position.y <= 100, "y " + i);
  }
  assert.deepEqual(starPosition(2), starPosition(2));
});

test("shuffle changes the selected star when more than one exists", () => {
  const items = [{ id:"a" }, { id:"b" }, { id:"c" }];
  assert.equal(selectNext("a", items, () => 0), "b");
  assert.equal(selectNext("a", items, () => .99), "c");
  assert.equal(selectNext("a", [{ id:"a" }]), "a");
  assert.equal(selectNext("a", []), null);
});

test("maximum memory count is enforced when importing", () => {
  const a = normalizeArchive({ version:1, memories:Array.from({ length:MAX_MEMORIES + 50 }, (_, i) => ({ id:String(i), title:"Title", note:"Body" })) });
  assert.equal(a.memories.length, MAX_MEMORIES);
});
