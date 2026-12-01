import {
  STORE_KEY, MAX_MEMORIES, CATEGORY_LABELS, CATEGORIES,
  freshArchive, normalizeArchive, newMemory, starPosition, escapeHtml, cleanText, selectNext
} from "./core.mjs";

const byId = id => document.getElementById(id);
const $ = byId;
const dialogs = ["momentDialog", "letterDialog", "settingsDialog", "aboutDialog"];
let archive;
let loadWarning = "";
try {
  const saved = localStorage.getItem(STORE_KEY);
  archive = saved ? normalizeArchive(JSON.parse(saved)) : freshArchive();
} catch (error) {
  archive = freshArchive();
  loadWarning = "A saved archive could not be opened. Your browser data was not overwritten; restore a backup if needed.";
}
let selectedId = archive.memories[0]?.id || null;
let activeFilter = "all";
let searchTerm = "";
let editingId = null;
let toastTimer = 0;

function announce(message) {
  const el = $("toast");
  el.textContent = message;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 4000);
}

function persist(successMessage = "") {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(archive));
    if (successMessage) announce(successMessage);
    return true;
  } catch {
    announce("Changes appear here, but this browser could not save them. Export a JSON backup now.");
    return false;
  }
}

function safelyUpdate(mutator, message = "") {
  mutator();
  archive = normalizeArchive(archive);
  if (!archive.memories.some(m => m.id === selectedId)) selectedId = archive.memories[0]?.id || null;
  render();
  persist(message);
}

function prettyDate(date) {
  if (!date) return "";
  const parsed = new Date(date + "T12:00:00");
  return Number.isFinite(parsed.getTime())
    ? new Intl.DateTimeFormat(undefined, { month:"short", day:"numeric", year:"numeric" }).format(parsed)
    : "";
}

function categoryLabel(category) {
  return CATEGORY_LABELS[category] || CATEGORY_LABELS.joy;
}

function render() {
  document.documentElement.dataset.theme = archive.theme;
  $("themeButton").textContent = archive.theme === "night" ? "☼" : "☾";
  $("themeButton").setAttribute("aria-label", "Switch to " + (archive.theme === "night" ? "day" : "night") + " mode");
  $("toName").textContent = archive.to;
  $("fromName").textContent = archive.from;
  const count = archive.memories.length;
  $("memoryCount").textContent = String(count).padStart(2, "0");
  $("skyCount").textContent = count + (count === 1 ? " star" : " stars");
  const sentence = archive.letter.split("\n").map(s => s.trim()).find(s => s.length > 35);
  $("letterSnippet").textContent = sentence ? (sentence.length > 118 ? sentence.slice(0, 115) + "..." : sentence) : archive.letter.slice(0, 118);
  $("starterNotice").hidden = !archive.memories.some(memory => memory.starter);
  renderStars();
  renderFeatured();
  renderMemories();
}

function renderStars() {
  const layer = $("starLayer");
  const fragment = document.createDocumentFragment();
  archive.memories.forEach((memory, index) => {
    const star = document.createElement("button");
    const pos = starPosition(index);
    star.type = "button";
    star.className = "star" + (memory.id === selectedId ? " selected" : "");
    star.style.left = pos.x + "%";
    star.style.top = pos.y + "%";
    star.style.zIndex = memory.id === selectedId ? "2" : "1";
    star.dataset.category = memory.category;
    star.setAttribute("aria-pressed", String(memory.id === selectedId));
    star.setAttribute("aria-label", "Read star: " + memory.title);
    star.title = memory.title;
    const core = document.createElement("span");
    core.className = "star-core";
    core.setAttribute("aria-hidden", "true");
    star.append(core);
    star.addEventListener("click", () => selectMemory(memory.id));
    fragment.appendChild(star);
  });
  layer.replaceChildren(fragment);
}

function renderFeatured() {
  const node = $("featuredCard");
  const memory = archive.memories.find(m => m.id === selectedId);
  if (!memory) {
    node.innerHTML = '<div class="featured-meta">YOUR FIRST STAR <span class="tag">A fresh beginning</span></div><h3>A sky waiting for your story</h3><p>Add a small moment and watch a star appear. Every universe starts somewhere.</p><div class="featured-actions"><button type="button" data-action="add">Add your first star ↗</button></div>';
    return;
  }
  const date = prettyDate(memory.date);
  node.innerHTML =
    '<div class="featured-meta">' + escapeHtml(categoryLabel(memory.category)) +
    '<span class="tag">' + (memory.starter ? "Starter prompt" : (date ? escapeHtml(date) : "A moment to keep")) + '</span></div>' +
    '<h3>' + escapeHtml(memory.title) + '</h3>' +
    '<p>' + escapeHtml(memory.note) + '</p>' +
    '<div class="featured-actions">' +
    (memory.starter
      ? '<button type="button" data-action="inspire">Use this prompt ↗</button>'
      : '<button type="button" data-action="edit">Edit memory ↗</button>') +
    '<button type="button" data-action="delete">Remove star</button></div>';
}

function renderMemories() {
  const fragment = document.createDocumentFragment();
  const list = archive.memories.filter(item => {
    const categoryMatches = activeFilter === "all" || item.category === activeFilter;
    const words = (item.title + " " + item.note).toLocaleLowerCase();
    return categoryMatches && words.includes(searchTerm);
  });
  document.querySelectorAll("[data-filter]").forEach(button => {
    const active = button.dataset.filter === activeFilter;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
  });
  for (const memory of list) {
    const card = document.createElement("button");
    card.type = "button";
    card.className = "memory-card";
    card.dataset.category = memory.category;
    card.setAttribute("aria-label", "Open: " + memory.title);
    const symbol = { joy:"✳", gratitude:"♡", courage:"✦", adventure:"✧" }[memory.category] || "✳";
    card.innerHTML =
      '<span class="memory-card-icon" aria-hidden="true">' + symbol + '</span>' +
      '<h3>' + escapeHtml(memory.title) + '</h3>' +
      '<p>' + escapeHtml(memory.note) + '</p>' +
      '<span class="memory-card-foot"><span>' + escapeHtml(categoryLabel(memory.category)) +
      (memory.starter ? " · PROMPT" : "") + '</span><span aria-hidden="true">↗</span></span>';
    card.addEventListener("click", () => {
      selectMemory(memory.id);
      document.querySelector(".observatory").scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block:"center" });
    });
    fragment.appendChild(card);
  }
  $("memoryGrid").replaceChildren(fragment);
  $("noResults").hidden = list.length > 0;
}

function selectMemory(id) {
  if (!archive.memories.some(memory => memory.id === id)) return;
  selectedId = id;
  renderStars();
  renderFeatured();
}

function showDialog(id) {
  const dialog = $(id);
  if (!dialog.open) dialog.showModal();
}
function closeDialog(id) {
  if ($(id).open) $(id).close();
}
function resetMomentForm(memory = null) {
  $("momentForm").reset();
  editingId = memory?.id || null;
  $("momentDialogTitle").textContent = memory ? "Give this memory a little polish." : "Hold on to this moment.";
  if (memory) {
    $("momentTitle").value = memory.title;
    $("momentNote").value = memory.note;
    $("momentCategory").value = memory.category;
    $("momentDate").value = memory.date;
  }
  showDialog("momentDialog");
  $("momentTitle").focus();
}
function writeFromPrompt() {
  const memory = archive.memories.find(m => m.id === selectedId);
  resetMomentForm();
  if (memory) $("momentTitle").placeholder = memory.title;
}

function exportFile(filename, content, mime) {
  const blob = new Blob([content], { type:mime });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
function safeSlug(value) {
  return cleanText(value, 50).toLocaleLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "a-friend";
}

function generateGiftHTML() {
  const e = escapeHtml;
  const memories = archive.memories.filter(memory => !memory.starter);
  const moments = memories.map(memory => (
    '<details class="moment"><summary><span class="symbol">✦</span><span class="moment-title">' + e(memory.title) +
    '</span><span class="tag">' + e(categoryLabel(memory.category)) + '</span></summary><p>' +
    e(memory.note) + '</p>' + (memory.date ? '<small>' + e(prettyDate(memory.date)) + '</small>' : '') + '</details>'
  )).join("\n");
  const letterParagraphs = e(archive.letter).split(/\r?\n/).map(line => line ? '<p>' + line + '</p>' : '<div class="pause"></div>').join("");
  const style = [
    ':root{color-scheme:dark}*{box-sizing:border-box}html{background:#10192d}body{margin:0;padding:5vh 20px 60px;background:radial-gradient(ellipse at 50% 3%,#283858,#10192d 65%);font-family:system-ui,-apple-system,sans-serif;color:#f8f2e7;min-height:100vh}',
    'main{max-width:790px;margin:auto}header{text-align:center;padding:60px 10px 48px}.tiny{color:#dfbb90;font-weight:700;letter-spacing:.24em;font-size:10px}.star{color:#e6c18e;font-size:42px;margin-bottom:12px}',
    'h1,h2,.moment-title{font-family:Georgia,serif;font-weight:400}h1{font-size:clamp(53px,10vw,92px);line-height:1.08;letter-spacing:-.05em;margin:20px 0}h1 em{color:#e9c69a}header p{color:#b9c5dc;line-height:1.8}.from{font-size:13px;color:#dac7b0}',
    '.letter{padding:clamp(26px,6vw,60px);border:1px solid #46516a;background:rgba(22,34,58,.9);border-radius:20px;box-shadow:0 24px 75px #0003}.letter h2{font-size:36px;letter-spacing:-.04em;margin:12px 0 25px}.letter p{line-height:1.9;font-size:15px;color:#e5e2df;white-space:pre-wrap;margin:0 0 12px}.pause{height:12px}',
    '.moments{margin-top:55px}.moments h2{font-size:34px;letter-spacing:-.04em;margin:10px 0 25px}.moment{border:1px solid #394962;border-radius:12px;background:#18263e;margin-bottom:10px}.moment summary{cursor:pointer;padding:21px;display:flex;align-items:center;gap:17px;list-style:none}.moment summary::-webkit-details-marker{display:none}.symbol{color:#e6c18e}.moment-title{flex:1;font-size:19px}.tag{color:#dbc49e;font-size:10px;text-transform:uppercase;letter-spacing:.08em}.moment p{white-space:pre-wrap;color:#d2d8e4;line-height:1.9;margin:0;padding:0 24px 13px}.moment small{display:block;padding:0 24px 20px;color:#ddc19d}',
    '.empty{color:#acb8cf;line-height:1.7}.footer{text-align:center;color:#a6b5c9;font-size:11px;margin:70px 0 20px}.footer strong{color:#e7c797}@media(max-width:560px){.moment summary{gap:9px}.moment-title{font-size:16px}.tag{font-size:9px}.letter h2{font-size:30px}}'
  ].join("");
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark"><title>A little universe for ' + e(archive.to) + '</title><style>' + style + '</style></head>' +
    '<body><main><header><div class="star" aria-hidden="true">✳</div><span class="tiny">A LITTLE UNIVERSE, JUST FOR YOU</span><h1>Some people<br>feel like <em>home.</em></h1><p>For <strong>' + e(archive.to) + '</strong> · from <strong>' + e(archive.from) + '</strong></p></header>' +
    '<section class="letter" aria-label="A letter"><span class="tiny">WORDS THAT STAY</span><h2>Dear ' + e(archive.to) + ',</h2>' + letterParagraphs + '</section>' +
    '<section class="moments"><span class="tiny">A CONSTELLATION OF REMEMBERING</span><h2>The little things we keep ✦</h2>' +
    (moments || '<p class="empty">Our story still has so many little stars ahead of it.</p>') + '</section>' +
    '<div class="footer">A keepsake made with <strong>Little Universe</strong>. No internet, accounts or scripts needed.<br>This file contains the words shared with you; please keep it somewhere safe.</div></main></body></html>';
}

$("newMoment").addEventListener("click", () => resetMomentForm());
$("emptyAdd").addEventListener("click", () => resetMomentForm());
$("personalizeButton").addEventListener("click", () => {
  $("nameTo").value = archive.to;
  $("nameFrom").value = archive.from;
  showDialog("settingsDialog");
});
function openLetter() {
  $("letterText").value = archive.letter;
  showDialog("letterDialog");
}
$("letterButton").addEventListener("click", openLetter);
$("letterLink").addEventListener("click", openLetter);
$("aboutButton").addEventListener("click", () => showDialog("aboutDialog"));
$("themeButton").addEventListener("click", () => safelyUpdate(() => {
  archive.theme = archive.theme === "night" ? "day" : "night";
}));
$("surpriseButton").addEventListener("click", () => {
  const id = selectNext(selectedId, archive.memories);
  if (!id) return announce("Add your first star to start exploring.");
  selectMemory(id);
});
$("categoryFilters").addEventListener("click", event => {
  const button = event.target.closest("[data-filter]");
  if (!button) return;
  activeFilter = button.dataset.filter;
  renderMemories();
});
$("searchInput").addEventListener("input", event => {
  searchTerm = event.target.value.trim().toLocaleLowerCase();
  renderMemories();
});
$("featuredCard").addEventListener("click", event => {
  const button = event.target.closest("[data-action]");
  if (!button) return;
  const action = button.dataset.action;
  const memory = archive.memories.find(m => m.id === selectedId);
  if (action === "add") return resetMomentForm();
  if (action === "inspire") return writeFromPrompt();
  if (!memory) return;
  if (action === "edit") return resetMomentForm(memory);
  if (action === "delete" && window.confirm("Remove this star from your universe? This cannot be undone unless you have a backup.")) {
    safelyUpdate(() => {
      archive.memories = archive.memories.filter(m => m.id !== selectedId);
      selectedId = archive.memories[0]?.id || null;
    }, "That star has been removed.");
  }
});
$("removeStarters").addEventListener("click", () => {
  if (!window.confirm("Clear the example prompts? Your own memories will stay.")) return;
  safelyUpdate(() => { archive.memories = archive.memories.filter(m => !m.starter); }, "The sky is ready for your stories.");
});
$("momentForm").addEventListener("submit", event => {
  event.preventDefault();
  const form = event.currentTarget;
  try {
    const memory = newMemory({
      title:form.elements.title.value,
      note:form.elements.note.value,
      category:form.elements.category.value,
      date:form.elements.date.value
    });
    if (editingId) {
      const index = archive.memories.findIndex(m => m.id === editingId);
      if (index === -1) throw new Error("The memory was not found.");
      memory.id = editingId;
      safelyUpdate(() => { archive.memories[index] = memory; selectedId = memory.id; }, "A moment, beautifully remembered.");
    } else {
      if (archive.memories.length >= MAX_MEMORIES) throw new Error("Your sky is full (120 stars). Export an archive before making room.");
      safelyUpdate(() => { archive.memories.unshift(memory); selectedId = memory.id; }, "A new star is shining in your sky ✦");
    }
    closeDialog("momentDialog");
  } catch (error) { announce(error.message); }
});
$("settingsForm").addEventListener("submit", event => {
  event.preventDefault();
  safelyUpdate(() => {
    archive.to = cleanText($("nameTo").value, 55);
    archive.from = cleanText($("nameFrom").value, 55);
  }, "Your dedication is saved.");
  closeDialog("settingsDialog");
});
$("letterForm").addEventListener("submit", event => {
  event.preventDefault();
  safelyUpdate(() => { archive.letter = cleanText($("letterText").value, 5000); }, "Your letter is safe in this browser.");
  closeDialog("letterDialog");
});
dialogs.forEach(id => {
  $(id).querySelectorAll("[data-close]").forEach(button => button.addEventListener("click", () => closeDialog(id)));
  $(id).addEventListener("click", event => {
    if (event.target === $(id)) closeDialog(id);
  });
});
$("giftButton").addEventListener("click", () => {
  exportFile("little-universe-for-" + safeSlug(archive.to) + ".html", generateGiftHTML(), "text/html;charset=utf-8");
  announce("Their keepsake is ready to share. Preview the HTML file before sending.");
});
$("exportJson").addEventListener("click", () => {
  $("backupDropdown").open = false;
  exportFile("little-universe-backup.json", JSON.stringify(archive, null, 2), "application/json;charset=utf-8");
  announce("Backup downloaded. Keep it somewhere you trust.");
});
$("importJson").addEventListener("click", () => {
  $("backupDropdown").open = false;
  $("importFile").click();
});
$("importFile").addEventListener("change", async event => {
  const file = event.target.files?.[0];
  event.target.value = "";
  if (!file) return;
  if (file.size > 1024 * 1024) return announce("That archive is too large (maximum 1 MB).");
  try {
    const incoming = normalizeArchive(JSON.parse(await file.text()));
    if (!window.confirm("Replace this browser's Little Universe with the imported archive? Export a backup first if you want to keep your current memories.")) return;
    archive = incoming;
    selectedId = archive.memories[0]?.id || null;
    activeFilter = "all";
    searchTerm = "";
    $("searchInput").value = "";
    render();
    persist("Your saved universe has been restored.");
  } catch (error) { announce("Import failed: " + (error?.message || "Not a valid archive.")); }
});
document.addEventListener("keydown", event => {
  if (event.metaKey || event.ctrlKey || event.altKey) return;
  if (dialogs.some(id => $(id).open)) return;
  const target = event.target;
  if (target instanceof HTMLElement && (target.matches("input,textarea,select") || target.isContentEditable)) return;
  if (event.key.toLowerCase() === "n") resetMomentForm();
  if (event.key.toLowerCase() === "l") openLetter();
  if (event.key === "/") {
    event.preventDefault();
    $("searchInput").focus();
  }
});
window.addEventListener("storage", event => {
  if (event.key !== STORE_KEY || !event.newValue) return;
  try {
    archive = normalizeArchive(JSON.parse(event.newValue));
    selectedId = archive.memories[0]?.id || null;
    render();
    announce("Your universe was updated in another tab.");
  } catch { /* Never overwrite an active archive with malformed data. */ }
});

render();
if (loadWarning) setTimeout(() => announce(loadWarning), 400);
if ("serviceWorker" in navigator && location.protocol !== "file:") {
  window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js").catch(() => {}));
}
