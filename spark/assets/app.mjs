import {
  sampleWave, waveMetrics, solveResistors, subnetInfo,
  logicGate, halfAdder, gateTruthTable
} from "./core.mjs";

const $ = id => document.getElementById(id);
const names = {
  home: "Overview", signals: "Signal studio", circuits: "Circuit bench",
  network: "Network toolkit", logic: "Logic lab",
  notebook: "Field notebook", letter: "A little letter"
};
const storage = "spark-engineers-desk-notes-v1";
const themeStorage = "spark-engineers-desk-theme";
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
let view = "home";
let toastTimer;
let waveformRunning = !reducedMotion.matches;
let lastFrame = 0;
let lastCircuit = null;
let lastNetwork = null;
let signal = { type: "sine", frequency: 35, amplitude: 2, phase: 0 };
let notes = [];

function text(id, value) { $(id).textContent = value; }
function fixed(n, digits = 2) { return Number(n).toFixed(digits); }
function engineering(n, unit) {
  const a = Math.abs(n);
  if (a === 0) return "0 " + unit;
  const scales = [[1e9, "G"], [1e6, "M"], [1e3, "k"], [1, ""], [1e-3, "m"], [1e-6, "µ"], [1e-9, "n"]];
  const selected = scales.find(([scale]) => a >= scale) || scales[scales.length - 1];
  return (n / selected[0]).toLocaleString("en", { maximumFractionDigits: 3 }) + " " + selected[1] + unit;
}
function toast(message) {
  const el = $("toast");
  el.textContent = message;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 3700);
}
function store(key, value) {
  try { localStorage.setItem(key, value); return true; } catch { return false; }
}
function retrieve(key) {
  try { return localStorage.getItem(key); } catch { return null; }
}
function showView(next, changeHash = true) {
  if (!(next in names)) return;
  view = next;
  document.querySelectorAll(".view").forEach(section => { section.hidden = section.dataset.view !== next; });
  document.querySelectorAll(".nav-item[data-view-switch]").forEach(button => {
    const active = button.dataset.viewSwitch === next;
    button.classList.toggle("active", active);
    if (active) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  });
  text("currentView", names[next]);
  document.title = names[next] + " · SPARK";
  if (changeHash && location.hash !== "#" + next) history.replaceState(null, "", "#" + next);
  if ($("commandDialog").open) $("commandDialog").close();
  window.scrollTo({ top: 0, behavior: reducedMotion.matches ? "instant" : "smooth" });
  if (next === "signals" || next === "home") requestAnimationFrame(renderScopes);
}

document.addEventListener("click", event => {
  const target = event.target.closest("[data-view-switch]");
  if (!target) return;
  event.preventDefault();
  showView(target.dataset.viewSwitch);
});
window.addEventListener("hashchange", () => {
  const target = location.hash.slice(1);
  if (target in names) showView(target, false);
});

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  text("themeToggle", theme === "dark" ? "☀" : "☾");
  $("themeToggle").setAttribute("aria-label", theme === "dark" ? "Switch to light theme" : "Switch to dark theme");
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = theme === "dark" ? "#111a17" : "#f6f7f3";
}
applyTheme(retrieve(themeStorage) === "dark" ? "dark" : "light");
$("themeToggle").addEventListener("click", () => {
  const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  applyTheme(next);
  store(themeStorage, next);
});

const dialog = $("commandDialog");
$("openCommand").addEventListener("click", () => {
  if (!dialog.open) dialog.showModal();
  $("commandSearch").value = "";
  filterCommands("");
  $("commandSearch").focus();
});
$("closeCommand").addEventListener("click", () => dialog.close());
dialog.addEventListener("click", e => { if (e.target === dialog) dialog.close(); });
document.addEventListener("keydown", e => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
    e.preventDefault();
    dialog.open ? dialog.close() : $("openCommand").click();
  }
});
function filterCommands(q) {
  document.querySelectorAll("#commandResults button").forEach(button => {
    button.hidden = !button.textContent.toLowerCase().includes(q.toLowerCase());
  });
}
$("commandSearch").addEventListener("input", e => filterCommands(e.target.value));

/* ── 01: Signals ──────────────────────────────────────────── */
function syncSignal() {
  signal = {
    type: $("waveType").value,
    frequency: Number($("frequency").value),
    amplitude: Number($("amplitude").value),
    phase: Number($("phase").value)
  };
  const m = waveMetrics(signal.type, signal.frequency, signal.amplitude);
  text("frequencyValue", signal.frequency + " Hz");
  text("amplitudeValue", fixed(signal.amplitude, 1) + " V");
  text("phaseValue", signal.phase + "°");
  text("metricFreq", signal.frequency + " Hz");
  text("metricPeriod", fixed(m.periodMs, 2) + " ms");
  text("metricRms", fixed(m.rms, 3) + " V");
  text("metricVpp", fixed(m.peakToPeak, 2) + " V");
  if (!waveformRunning) renderScopes();
}
["waveType", "frequency", "amplitude", "phase"].forEach(id => $(id).addEventListener("input", syncSignal));
$("scopeToggle").addEventListener("click", () => {
  waveformRunning = !waveformRunning;
  text("scopeToggle", waveformRunning ? "Pause" : "Play");
  text("scopeStatus", waveformRunning ? "● LIVE" : "Ⅱ PAUSED");
  if (!waveformRunning) renderScopes();
});
if (!waveformRunning) {
  text("scopeToggle", "Play");
  text("scopeStatus", "Ⅱ PAUSED");
}

function drawScope(canvas, preview = false, timestamp = 0) {
  if (!canvas || canvas.clientWidth <= 0) return;
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  const ratio = Math.min(2, window.devicePixelRatio || 1);
  if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) {
    canvas.width = Math.round(w * ratio);
    canvas.height = Math.round(h * ratio);
  }
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = "#102822";
  ctx.fillRect(0, 0, w, h);
  const left = preview ? 14 : 38, right = preview ? 12 : 18;
  const top = preview ? 8 : 22, bottom = preview ? 8 : 29;
  const plotW = w - left - right, plotH = h - top - bottom, ymid = top + plotH / 2;
  ctx.lineWidth = 1;
  for (let i = 0; i <= 10; i++) {
    const x = left + (plotW * i) / 10;
    ctx.strokeStyle = i === 5 ? "#356b54" : "#254539";
    ctx.beginPath(); ctx.moveTo(x, top); ctx.lineTo(x, top + plotH); ctx.stroke();
  }
  for (let i = 0; i <= 8; i++) {
    const y = top + (plotH * i) / 8;
    ctx.strokeStyle = i === 4 ? "#356b54" : "#254539";
    ctx.beginPath(); ctx.moveTo(left, y); ctx.lineTo(left + plotW, y); ctx.stroke();
  }
  if (!preview) {
    ctx.fillStyle = "#759b89"; ctx.font = "10px monospace"; ctx.textAlign = "right";
    ctx.fillText("+5", left - 7, top + 4);
    ctx.fillText("0", left - 7, ymid + 3);
    ctx.fillText("−5", left - 7, top + plotH);
    ctx.textAlign = "center";
    for (let i = 0; i <= 5; i++) ctx.fillText(i * 20 + "ms", left + plotW * i / 5, h - 8);
  }
  const f = preview ? 35 : signal.frequency;
  const A = preview ? 2 : signal.amplitude;
  const type = preview ? "sine" : signal.type;
  const phase = preview ? 0 : signal.phase;
  const shift = waveformRunning ? timestamp * .0014 : 0;
  ctx.shadowBlur = preview ? 11 : 10;
  ctx.shadowColor = "rgba(142, 243, 184, .65)";
  ctx.strokeStyle = "#93f4bd";
  ctx.lineWidth = preview ? 2.6 : 2.2;
  ctx.beginPath();
  const samples = Math.min(1100, Math.max(250, Math.ceil(plotW * 2)));
  for (let i = 0; i <= samples; i++) {
    const fraction = i / samples;
    const radians = 2 * Math.PI * f * (fraction * .1) + phase * Math.PI / 180 + shift;
    const v = sampleWave(type, radians) * A;
    const x = left + plotW * fraction;
    const y = ymid - (v / 5) * plotH * .46;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.shadowBlur = 0;
  if (!preview) {
    ctx.fillStyle = "#89e6ad";
    ctx.fillRect(left + 5, top + 8, 6, 6);
    ctx.fillStyle = "#a4cfb5"; ctx.textAlign = "left"; ctx.font = "10px monospace";
    ctx.fillText("CH A", left + 16, top + 14);
  }
}
function renderScopes(timestamp = 0) {
  if (view === "home") drawScope($("heroScope"), true, timestamp);
  if (view === "signals") drawScope($("scopeCanvas"), false, timestamp);
}
function animationLoop(time) {
  if (time - lastFrame > 35) {
    lastFrame = time;
    renderScopes(time);
  }
  requestAnimationFrame(animationLoop);
}
window.addEventListener("resize", () => requestAnimationFrame(renderScopes));
reducedMotion.addEventListener?.("change", e => {
  if (e.matches) {
    waveformRunning = false;
    text("scopeToggle", "Play");
    text("scopeStatus", "Ⅱ PAUSED");
  }
});
syncSignal();
requestAnimationFrame(animationLoop);

/* ── 02: Circuits ─────────────────────────────────────────── */
function diagramMarkup(result) {
  const labels = result.branches.map(b => "R" + b.index + "  " + engineering(b.resistance, "Ω"));
  const open = '<svg viewBox="0 0 600 340" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">';
  if (result.topology === "series") {
    let output = open;
    output += '<path class="wire" d="M70 90H125M215 90H245M335 90H365M455 90H530V265H70V200M70 90V140"/>';
    output += '<circle class="source" cx="70" cy="170" r="30"/>';
    output += '<text x="70" y="162">+</text><text x="70" y="188">−</text>';
    [125, 245, 365].forEach((x, i) => {
      output += '<rect class="resistor" x="' + x + '" y="70" width="90" height="40" rx="5"/>';
      output += '<text x="' + (x + 45) + '" y="60" class="small-label">' + labels[i] + '</text>';
    });
    output += '<text x="70" y="232" class="small-label">' + engineering(result.sourceVoltage, "V") + '</text>';
    return output + '</svg>';
  }
  let output = open;
  output += '<path class="wire" d="M80 135V65H530M80 195V280H530M175 65V128M175 191V280M305 65V128M305 191V280M435 65V128M435 191V280"/>';
  output += '<circle class="source" cx="80" cy="165" r="30"/>';
  output += '<text x="80" y="156">+</text><text x="80" y="181">−</text>';
  [175,305,435].forEach((x,i) => {
    output += '<rect class="resistor" x="' + (x - 28) + '" y="128" width="56" height="63" rx="5"/>';
    output += '<text x="' + x + '" y="163" class="small-label">R' + (i + 1) + '</text>';
    output += '<text x="' + x + '" y="216" class="small-label">' + engineering(result.branches[i].resistance, "Ω") + '</text>';
  });
  output += '<text x="80" y="237" class="small-label">' + engineering(result.sourceVoltage, "V") + '</text>';
  return output + '</svg>';
}
function syncCircuit() {
  const r = ["r1","r2","r3"].map(id => Number($(id).value));
  const v = Number($("voltage").value);
  const valid = r.every((x, i) => x > 0 && x <= 1e9 && $(["r1","r2","r3"][i]).value !== "") &&
    v >= 0 && v <= 1000 && $("voltage").value !== "";
  if (!valid) {
    $("circuitError").hidden = false;
    text("circuitError", "Enter positive resistances up to 1 GΩ and a source voltage from 0 to 1000 V.");
    lastCircuit = null;
    return;
  }
  $("circuitError").hidden = true;
  try {
    const result = solveResistors(r, v, $("topology").value);
    lastCircuit = result;
    text("equivalentResistance", engineering(result.equivalent, "Ω"));
    text("totalCurrent", engineering(result.totalCurrent, "A"));
    text("totalPower", engineering(result.totalPower, "W"));
    text("schematicVoltage", engineering(v, "V") + " DC");
    text("schematicMode", result.topology.toUpperCase());
    $("circuitDiagram").innerHTML = diagramMarkup(result);
    $("circuitDiagram").setAttribute("aria-label", result.topology + " circuit with three ideal resistors and " + v + " volt source");
    const rows = $("componentRows");
    rows.replaceChildren();
    for (const b of result.branches) {
      const tr = document.createElement("tr");
      ["R" + b.index, engineering(b.resistance,"Ω"), engineering(b.voltage,"V"),
        engineering(b.current,"A"), engineering(b.power,"W")].forEach(v => {
        const td = document.createElement("td"); td.textContent = v; tr.append(td);
      });
      rows.append(tr);
    }
  } catch (e) {
    lastCircuit = null;
    $("circuitError").hidden = false; text("circuitError", e.message);
  }
}
["r1", "r2", "r3", "voltage", "topology"].forEach(id => {
  $(id).addEventListener("input", syncCircuit);
  $(id).addEventListener("change", syncCircuit);
});
syncCircuit();

/* ── 03: Networking ──────────────────────────────────────── */
function syncNetwork() {
  try {
    const result = subnetInfo($("ipAddress").value.trim(), $("prefix").value);
    lastNetwork = result;
    $("networkError").hidden = true;
    text("networkAddress", result.network + "/" + result.cidr);
    text("ipClass", result.privateRange ? "RFC 1918 · PRIVATE ADDRESS" : "NOT RFC 1918 · PRIVATE");
    text("subnetMask", result.mask);
    text("wildcardMask", result.wildcard);
    text("broadcastAddress", result.broadcast);
    text("firstHost", result.first);
    text("lastHost", result.last);
    text("usableHosts", result.hosts.toLocaleString("en"));
    text("binaryAddress", result.binary);
  } catch (e) {
    lastNetwork = null;
    $("networkError").hidden = false;
    text("networkError", e.message);
  }
}
$("networkForm").addEventListener("submit", e => { e.preventDefault(); syncNetwork(); });
["ipAddress","prefix"].forEach(id => $(id).addEventListener("input", syncNetwork));
document.querySelectorAll("[data-prefix]").forEach(button => button.addEventListener("click", () => {
  $("prefix").value = button.dataset.prefix;
  syncNetwork();
}));
syncNetwork();

/* ── 04: Digital logic ───────────────────────────────────── */
let bitA = 0, bitB = 0;
function syncLogic() {
  const name = $("gateType").value;
  const result = logicGate(name, bitA, bitB);
  for (const [id, n] of [["inputA",bitA],["inputB",bitB]]) {
    const button = $(id);
    button.setAttribute("aria-pressed", String(Boolean(n)));
    button.querySelector("strong").textContent = n;
  }
  text("gateSymbol", name);
  text("logicOutput", result);
  text("logicStatus", result ? "HIGH · ON" : "LOW · OFF");
  $("logicOutput").parentElement.classList.toggle("is-on", result === 1);
  const adder = halfAdder(bitA, bitB);
  text("adderSum", adder.sum);
  text("adderCarry", adder.carry);
  const tbody = $("truthRows");
  tbody.replaceChildren();
  for (const row of gateTruthTable(name)) {
    const tr = document.createElement("tr");
    if (row.a === bitA && row.b === bitB) tr.className = "selected";
    for (const val of [row.a,row.b,row.output]) {
      const td = document.createElement("td"); td.textContent = val; tr.append(td);
    }
    tbody.append(tr);
  }
}
$("inputA").addEventListener("click", () => { bitA ^= 1; syncLogic(); });
$("inputB").addEventListener("click", () => { bitB ^= 1; syncLogic(); });
$("gateType").addEventListener("change", syncLogic);
syncLogic();

/* ── Field notebook ─────────────────────────────────────── */
function loadNotes() {
  try {
    const parsed = JSON.parse(retrieve(storage) || "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(n => n && typeof n.title === "string" && typeof n.content === "string" &&
      typeof n.id === "string" && typeof n.timestamp === "string")
      .slice(0, 150)
      .map(n => ({ id: n.id.slice(0, 120), type: String(n.type || "THOUGHT").slice(0, 25),
        title: n.title.slice(0, 90), content: n.content.slice(0, 5000), timestamp: n.timestamp }));
  } catch { return []; }
}
function persistNotes() {
  const ok = store(storage, JSON.stringify(notes));
  if (!ok) toast("Browser storage is unavailable. Export your notes to keep a copy.");
  return ok;
}
function makeElement(tag, className, content) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (content !== undefined) element.textContent = content;
  return element;
}
function renderNotes() {
  text("noteCount", notes.length);
  text("noteListCount", notes.length + (notes.length === 1 ? " NOTE" : " NOTES"));
  const list = $("notesList");
  list.replaceChildren();
  if (notes.length === 0) {
    const empty = makeElement("div","empty-notes");
    empty.append(makeElement("span","", "✳"));
    empty.append(makeElement("h3","", "A blank page is a good beginning."));
    empty.append(makeElement("p","", "Save a lab snapshot or write your first thought."));
    list.append(empty);
    return;
  }
  for (const n of notes) {
    const item = makeElement("article","note-item");
    const head = makeElement("div","note-item-head");
    const heading = makeElement("div");
    heading.append(makeElement("span","note-type",n.type));
    heading.append(makeElement("h3","",n.title));
    head.append(heading);
    const remove = makeElement("button","note-remove","Delete");
    remove.type = "button"; remove.setAttribute("aria-label","Delete note: " + n.title);
    remove.addEventListener("click", () => {
      notes = notes.filter(note => note.id !== n.id);
      persistNotes(); renderNotes(); toast("Note deleted.");
    });
    head.append(remove);
    item.append(head);
    item.append(makeElement("p","",n.content));
    const date = makeElement("time","",new Date(n.timestamp).toLocaleString(undefined,{ dateStyle:"medium",timeStyle:"short" }));
    date.dateTime = n.timestamp;
    item.append(date); list.append(item);
  }
}
function addNote(type, title, content) {
  const note = {
    id: String(Date.now()) + "-" + Math.random().toString(36).slice(2,10),
    timestamp: new Date().toISOString(), type, title, content
  };
  notes.unshift(note);
  notes = notes.slice(0, 150);
  persistNotes(); renderNotes();
}
notes = loadNotes();
renderNotes();

$("noteForm").addEventListener("submit", e => {
  e.preventDefault();
  const title = $("noteTitle").value.trim();
  const content = $("noteText").value.trim();
  if (!title || !content) { toast("Please give your note a title and some content."); return; }
  addNote("THOUGHT",title.slice(0,90),content.slice(0,5000));
  $("noteForm").reset();
  toast("Your thought is saved on this device.");
});
document.querySelectorAll("[data-capture]").forEach(button => button.addEventListener("click", () => {
  const from = button.dataset.capture;
  let title = "", content = "";
  if (from === "signals") {
    const m = waveMetrics(signal.type, signal.frequency, signal.amplitude);
    title = "Signal · " + signal.type + " at " + signal.frequency + " Hz";
    content = "Peak amplitude: " + fixed(signal.amplitude,1) + " V\nPhase: " + signal.phase +
      "°\nPeriod: " + fixed(m.periodMs,3) + " ms\nRMS: " + fixed(m.rms,3) +
      " V\nVpp: " + fixed(m.peakToPeak,2) + " V";
  } else if (from === "circuits") {
    if (!lastCircuit) { toast("Correct your circuit inputs before saving."); return; }
    title = "Circuit · " + lastCircuit.topology;
    content = "Supply: " + engineering(lastCircuit.sourceVoltage,"V") +
      "\nEquivalent R: " + engineering(lastCircuit.equivalent,"Ω") +
      "\nTotal current: " + engineering(lastCircuit.totalCurrent,"A") +
      "\nTotal power: " + engineering(lastCircuit.totalPower,"W") +
      "\n" + lastCircuit.branches.map(b => "R" + b.index + ": " + engineering(b.resistance,"Ω") +
        ", " + engineering(b.voltage,"V") + ", " + engineering(b.current,"A")).join("\n");
  } else if (from === "network") {
    if (!lastNetwork) { toast("Correct your IP and CIDR before saving."); return; }
    title = "Network · " + lastNetwork.network + "/" + lastNetwork.cidr;
    content = "IP: " + lastNetwork.ip + "\nMask: " + lastNetwork.mask +
      "\nBroadcast: " + lastNetwork.broadcast + "\nHost range: " +
      lastNetwork.first + " – " + lastNetwork.last +
      "\nUsable host addresses: " + lastNetwork.hosts;
  } else if (from === "logic") {
    title = "Logic · " + $("gateType").value;
    content = "A=" + bitA + "  B=" + bitB +
      "\nGate output: " + logicGate($("gateType").value,bitA,bitB) +
      "\nHalf-adder sum: " + halfAdder(bitA,bitB).sum +
      "\nHalf-adder carry: " + halfAdder(bitA,bitB).carry;
  }
  addNote("LAB SNAPSHOT",title,content);
  toast("Lab snapshot captured. Find it in your Field Notebook.");
}));

$("exportNotes").addEventListener("click", () => {
  const backup = { format: "spark-notebook-v1", exportedAt: new Date().toISOString(), notes };
  const url = URL.createObjectURL(new Blob([JSON.stringify(backup,null,2)], { type:"application/json" }));
  const a = document.createElement("a");
  a.href = url; a.download = "spark-field-notebook.json";
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  toast("Your notebook has been exported as JSON.");
});

showView((location.hash.slice(1) in names) ? location.hash.slice(1) : "home", false);
