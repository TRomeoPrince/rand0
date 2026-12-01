export const STORE_KEY = "little-universe.v1";
export const MAX_MEMORIES = 120;
export const CATEGORIES = ["joy", "gratitude", "courage", "adventure"];
export const CATEGORY_LABELS = {
  joy: "Little joys",
  gratitude: "Gratitude",
  courage: "Courage",
  adventure: "Adventures"
};

export const STARTER_MEMORIES = [
  { id:"starter-joy", title:"The laugh worth keeping", note:"What is a moment that still makes you smile, even on an ordinary Tuesday?", category:"joy", date:"", starter:true },
  { id:"starter-gratitude", title:"The kindness you remember", note:"Who made a difficult day feel lighter? What would you like to tell them?", category:"gratitude", date:"", starter:true },
  { id:"starter-courage", title:"A brave little beginning", note:"Remember something that once felt impossible, until someone said: you can.", category:"courage", date:"", starter:true },
  { id:"starter-adventure", title:"The next beautiful chapter", note:"What place, promise or small adventure would you love to share someday?", category:"adventure", date:"", starter:true }
];

export const DEFAULT_LETTER = "Dear friend,\n\nThere are people who make ordinary days feel brighter just by being part of them.\n\nI hope you know that the little things count: the quiet kindness, the silly laughter, the brave beginnings, and the way you show up. This tiny universe is a place to keep those things close.\n\nOn the days when the world feels especially loud, may you find a star here that reminds you how much good you bring into it.\n\nWith care,\nSomeone rooting for you";

export function cleanText(value, max = 1200) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

export function validDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return "";
  const date = new Date(value + "T12:00:00Z");
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value ? value : "";
}

export function freshArchive() {
  return {
    version: 1,
    to: "a wonderful friend",
    from: "someone who cares",
    letter: DEFAULT_LETTER,
    theme: "night",
    memories: STARTER_MEMORIES.map(item => ({ ...item }))
  };
}

export function normalizeArchive(raw) {
  if (!raw || typeof raw !== "object" || raw.version !== 1 || !Array.isArray(raw.memories)) {
    throw new Error("This is not a Little Universe version 1 keepsake.");
  }
  if (raw.memories.length > 10000) throw new Error("This archive is too large.");
  const seen = new Set();
  const memories = [];
  for (const input of raw.memories) {
    if (!input || typeof input !== "object") continue;
    const title = cleanText(input.title, 80);
    const note = cleanText(input.note, 1200);
    if (!title || !note) continue;
    let id = cleanText(input.id, 100);
    if (!id || seen.has(id)) id = "import-" + memories.length + "-" + title.slice(0, 15);
    if (seen.has(id)) continue;
    seen.add(id);
    memories.push({
      id, title, note,
      category: CATEGORIES.includes(input.category) ? input.category : "joy",
      date: validDate(input.date),
      starter: input.starter === true
    });
    if (memories.length === MAX_MEMORIES) break;
  }
  return {
    version: 1,
    to: cleanText(raw.to, 55) || "a wonderful friend",
    from: cleanText(raw.from, 55) || "someone who cares",
    letter: cleanText(raw.letter, 5000) || DEFAULT_LETTER,
    theme: raw.theme === "day" ? "day" : "night",
    memories
  };
}

export function newMemory({ title, note, category, date }) {
  const t = cleanText(title, 80);
  const n = cleanText(note, 1200);
  if (!t || !n) throw new Error("A title and a memory are both needed.");
  const id = typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID()
    : "star-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2);
  return { id, title:t, note:n, category:CATEGORIES.includes(category) ? category : "joy", date:validDate(date), starter:false };
}

export function starPosition(index) {
  const angle = index * 2.399963229728653;
  const radius = 8 + Math.sqrt((index % 60) / 60) * 32;
  return {
    x: Math.round((50 + Math.cos(angle) * radius * 1.05) * 10) / 10,
    y: Math.round((44 + Math.sin(angle) * radius * .73) * 10) / 10
  };
}

export function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, c => ({
    "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"
  })[c]);
}

export function selectNext(currentId, memories, random = Math.random) {
  if (!memories.length) return null;
  if (memories.length === 1) return memories[0].id;
  const others = memories.filter(item => item.id !== currentId);
  return others[Math.min(others.length - 1, Math.floor(Math.max(0, random()) * others.length))].id;
}
