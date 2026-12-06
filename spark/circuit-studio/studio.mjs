import {
  COMPONENT_TYPES, DEFAULT_DIODE, createExampleCircuit, parseEngineeringValue,
  parseCircuitDescription, solveDC, solveAC, simulateTransient
} from "./engine.mjs";

const $ = id => document.getElementById(id);
const STORAGE_KEY = "spark-circuit-studio-v1";
let circuit = createExampleCircuit();
let imageUrl = null;
let plotState = null;

const meta = {
  resistor: { label: "RES", unit: "Ω", expected: "ohm", default: 1000 },
  capacitor: { label: "CAP", unit: "F", expected: "f", default: 10e-6 },
  inductor: { label: "IND", unit: "H", expected: "h", default: 0.1 },
  diode: { label: "DIODE", unit: "MODEL", expected: "", default: 0 },
  vsource: { label: "V SRC", unit: "V", expected: "v", default: 12 },
  isource: { label: "I SRC", unit: "A", expected: "a", default: 0.001 }
};
const esc = value => String(value ?? "").replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));

function toast(message) {
  const el = $("toast");
  el.textContent = message;
  el.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { el.hidden = true; }, 3200);
}
function engineering(value, unit = "", digits = 3) {
  if (!Number.isFinite(Number(value))) return "—";
  const n = Number(value);
  if (n === 0) return "0 " + unit;
  const abs = Math.abs(n);
  const scales = [[1e9, "G"], [1e6, "M"], [1e3, "k"], [1, ""], [1e-3, "m"], [1e-6, "µ"], [1e-9, "n"], [1e-12, "p"]];
  const selected = scales.find(([scale]) => abs >= scale) || scales[scales.length - 1];
  return (n / selected[0]).toLocaleString("en", { maximumFractionDigits: digits }) + " " + selected[1] + unit;
}
function editableValue(component) {
  const value = Number(component.value || 0);
  if (value === 0) return "0";
  const scales = [[1e6, "M"], [1e3, "k"], [1, ""], [1e-3, "m"], [1e-6, "u"], [1e-9, "n"]];
  const [scale, prefix] = scales.find(([s]) => Math.abs(value) >= s) || scales[scales.length - 1];
  return String(Number((value / scale).toPrecision(6))) + prefix;
}
function newId(type) {
  const prefix = ({ resistor: "R", capacitor: "C", inductor: "L", diode: "D", vsource: "V", isource: "I" })[type];
  let i = 1;
  while (circuit.components.some(component => component.id === prefix + i)) i++;
  return prefix + i;
}
function updateStatus(message) { $("analysisStatus").textContent = message; }

function renderComponents() {
  const host = $("componentList");
  host.replaceChildren();
  for (const component of circuit.components) {
    const info = meta[component.type];
    const row = document.createElement("div");
    row.className = "component-row";
    row.dataset.id = component.id;
    row.innerHTML =
      '<span class="component-type">' + info.label + '</span>' +
      '<input class="name-cell" aria-label="Component name" data-field="name" value="' + esc(component.name || component.id) + '">' +
      '<input class="node-one" aria-label="First node" data-field="n1" value="' + esc(component.n1) + '" placeholder="Node +">' +
      '<input class="node-two" aria-label="Second node" data-field="n2" value="' + esc(component.n2) + '" placeholder="Node −">' +
      '<div class="value-cell">' +
      (component.type === "diode"
        ? '<input aria-label="Diode model" data-field="model" value="' + esc(component.model || "1N4007") + '"><small>MODEL</small>'
        : '<input aria-label="Component value in ' + info.unit + '" data-field="value" value="' + esc(editableValue(component)) + '" spellcheck="false"><small>' + info.unit + (component.type === "vsource" ? " PEAK IF AC" : "") + '</small>') +
      '</div><button class="remove" type="button" data-remove="' + esc(component.id) + '" aria-label="Remove ' + esc(component.name || component.id) + '">×</button>';
    if (component.type === "vsource" || component.type === "isource") {
      const extra = document.createElement("div");
      extra.className = "component-meta";
      extra.style.cssText = "grid-column:2 / -1;display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding:2px 0 0";
      extra.innerHTML =
        '<label style="font:700 9px monospace;color:#87938b">WAVEFORM</label><select data-field="waveform" aria-label="Source waveform" style="padding:6px;border:1px solid #e1e8e0;border-radius:6px;background:#f8faf7;font-size:10px"><option value="dc">DC</option><option value="sine">Sine</option><option value="square">Square</option><option value="triangle">Triangle</option></select>' +
        '<label style="font:700 9px monospace;color:#87938b">FREQUENCY (Hz)</label><input data-field="frequency" aria-label="Source frequency in hertz" type="number" min="0" step="any" value="' + esc(component.frequency || 50) + '" style="width:95px;padding:6px;border:1px solid #e1e8e0;border-radius:6px;font-size:10px">';
      extra.querySelector('[data-field="waveform"]').value = component.waveform || "dc";
      row.append(extra);
    }
    host.append(row);
  }
  updateOutputOptions();
  renderSchematic();
}

function updateOutputOptions() {
  const select = $("outputComponent");
  const previous = select.value;
  select.replaceChildren();
  for (const component of circuit.components) {
    const option = document.createElement("option");
    option.value = component.id;
    option.textContent = (component.name || component.id) + " · " + meta[component.type].label;
    select.append(option);
  }
  if (circuit.components.some(component => component.id === previous)) select.value = previous;
  else {
    const load = circuit.components.find(component => /load/i.test(component.name || component.id));
    select.value = load?.id || circuit.components.find(component => component.type !== "vsource" && component.type !== "isource")?.id || circuit.components[0]?.id || "";
  }
}

function renderSchematic() {
  const nodes = [...new Set(circuit.components.flatMap(c => [c.n1, c.n2]))];
  const positions = new Map(nodes.map((node, index) => [node, 65 + index * 125]));
  const width = Math.max(420, 120 + nodes.length * 125);
  const height = Math.max(190, 95 + circuit.components.length * 58);
  const center = node => positions.get(node) || 65;
  let svg = '<svg viewBox="0 0 ' + width + ' ' + height + '" role="img" aria-label="Circuit netlist drawing">';
  for (const node of nodes) {
    const x = center(node);
    svg += '<line class="ground-line" x1="' + x + '" y1="35" x2="' + x + '" y2="' + (height - 30) + '" opacity=".14"/>';
    svg += '<text class="node-label" x="' + x + '" y="20">' + esc(node) + '</text>';
    if (node === "0") svg += '<path class="ground-line" d="M' + (x - 9) + ' ' + (height - 20) + 'h18 M' + (x - 6) + ' ' + (height - 14) + 'h12 M' + (x - 3) + ' ' + (height - 8) + 'h6"/>';
  }
  circuit.components.forEach((component, index) => {
    const y = 54 + index * 58;
    const x1 = center(component.n1), x2 = center(component.n2);
    const left = Math.min(x1, x2), right = Math.max(x1, x2);
    const middle = (left + right) / 2;
    const boxWidth = Math.min(96, Math.max(60, right - left - 24));
    const label = (component.name || component.id) + " · " + meta[component.type].label;
    svg += '<path class="wire" d="M' + left + ' ' + y + 'H' + (middle - boxWidth / 2) + ' M' + (middle + boxWidth / 2) + ' ' + y + 'H' + right + '"/>';
    if (component.type === "vsource" || component.type === "isource") {
      svg += '<circle class="part" cx="' + middle + '" cy="' + y + '" r="19"/><text class="part-label" x="' + middle + '" y="' + (y + 4) + '">' + (component.type === "vsource" ? "V" : "I") + '</text>';
    } else if (component.type === "capacitor") {
      svg += '<path class="part" d="M' + (middle - 7) + ' ' + (y - 19) + 'v38 M' + (middle + 7) + ' ' + (y - 19) + 'v38"/>';
    } else if (component.type === "inductor") {
      svg += '<path class="part" d="M' + (middle - 30) + ' ' + y + 'a8 8 0 0 1 16 0a8 8 0 0 1 16 0a8 8 0 0 1 16 0"/>';
    } else if (component.type === "diode") {
      svg += '<path class="part" d="M' + (middle - 17) + ' ' + (y - 14) + 'L' + (middle + 8) + ' ' + y + 'L' + (middle - 17) + ' ' + (y + 14) + 'Z M' + (middle + 12) + ' ' + (y - 17) + 'v34"/>';
    } else {
      svg += '<rect class="part" x="' + (middle - boxWidth / 2) + '" y="' + (y - 16) + '" width="' + boxWidth + '" height="32" rx="5"/>';
    }
    svg += '<text class="part-label" x="' + middle + '" y="' + (y + 33) + '">' + esc(label) + '</text>';
  });
  svg += '</svg>';
  $("schematic").innerHTML = svg;
  $("schematic").setAttribute("aria-label", "Netlist schematic with " + circuit.components.length + " components and " + nodes.length + " nodes");
}

function addComponent(type) {
  const id = newId(type);
  const component = { id, name: id, type, n1: "VIN", n2: "0", value: meta[type].default };
  if (type === "diode") Object.assign(component, DEFAULT_DIODE, { model: "1N4007" });
  if (type === "vsource") Object.assign(component, { waveform: "dc", frequency: 50, phase: 0, offset: 0, dc: 12 });
  if (type === "isource") Object.assign(component, { waveform: "dc", frequency: 50, phase: 0, offset: 0 });
  circuit.components.push(component);
  renderComponents();
  updateStatus(id + " added. Set its node connections and value before running the solver.");
}
$("addComponent").addEventListener("click", () => addComponent($("newType").value));

$("componentList").addEventListener("click", event => {
  const button = event.target.closest("[data-remove]");
  if (!button) return;
  circuit.components = circuit.components.filter(component => component.id !== button.dataset.remove);
  renderComponents();
  updateStatus("Component removed. Check for any nodes left floating.");
});
$("componentList").addEventListener("change", event => {
  const input = event.target.closest("[data-field]");
  if (!input) return;
  const row = input.closest(".component-row");
  const component = circuit.components.find(item => item.id === row?.dataset.id);
  if (!component) return;
  const field = input.dataset.field;
  try {
    if (field === "value") {
      component.value = parseEngineeringValue(input.value, meta[component.type].expected);
      if (component.type === "vsource" && component.waveform === "dc") component.dc = component.value;
    }
    else if (field === "frequency") component.frequency = Number(input.value);
    else if (field === "name") component.name = input.value.trim() || component.id;
    else if (field === "waveform") {
      component.waveform = input.value;
      if (component.type === "vsource") component.dc = input.value === "dc" ? Number(component.value) : Number(component.dc || 0);
    } else component[field] = input.value.trim();
    renderComponents();
    updateStatus(component.id + " updated. Run the analysis again to refresh the results.");
  } catch (error) {
    toast(error.message);
    input.focus();
  }
});

function showWarnings(warnings = []) {
  const box = $("parseWarnings");
  if (!warnings.length) { box.hidden = true; box.replaceChildren(); return; }
  box.hidden = false;
  box.replaceChildren();
  const title = document.createElement("strong");
  title.textContent = "Draft assumptions — verify these before trusting the calculation";
  const list = document.createElement("ul");
  warnings.forEach(warning => {
    const li = document.createElement("li");
    li.textContent = warning;
    list.append(li);
  });
  box.append(title, list);
}
$("buildFromText").addEventListener("click", () => {
  try {
    const parsed = parseCircuitDescription($("description").value);
    circuit = parsed.circuit;
    showWarnings(parsed.warnings);
    renderComponents();
    updateStatus("Draft created from your description. Inspect every component and connection, then choose an analysis.");
    toast("Circuit draft created. Verify the topology.");
  } catch (error) {
    $("parseWarnings").hidden = false;
    $("parseWarnings").textContent = error.message;
  }
});
$("loadExample").addEventListener("click", () => {
  circuit = createExampleCircuit();
  $("description").value = "A 12 V AC source at 50 Hz feeds a 10 kΩ resistor, a 100 mH inductor, a 10 µF capacitor, a 1N4007 diode and a 1 kΩ load in series.";
  showWarnings(["The example is an illustrative series chain, not a claim about your actual circuit.", "AC source amplitude is treated as peak voltage."]);
  renderComponents();
  updateStatus("Example loaded. Run transient simulation to inspect the waveform across the load.");
});
$("clearDescription").addEventListener("click", () => { $("description").value = ""; $("description").focus(); });

$("componentImage");
$("circuitImage").addEventListener("change", event => {
  const file = event.target.files?.[0];
  if (!file) return;
  if (!file.type.startsWith("image/") || file.size > 10 * 1024 * 1024) {
    toast("Choose an image under 10 MB.");
    event.target.value = "";
    return;
  }
  if (imageUrl) URL.revokeObjectURL(imageUrl);
  imageUrl = URL.createObjectURL(file);
  $("previewImage").src = imageUrl;
  $("imageName").textContent = file.name;
  $("imagePreview").hidden = false;
});
$("removeImage").addEventListener("click", () => {
  if (imageUrl) URL.revokeObjectURL(imageUrl);
  imageUrl = null;
  $("previewImage").removeAttribute("src");
  $("imagePreview").hidden = true;
  $("circuitImage").value = "";
});

$("saveCircuit").addEventListener("click", () => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(circuit));
    toast("Circuit saved in this browser.");
  } catch {
    toast("This browser could not save the circuit. Export the JSON instead.");
  }
});
$("exportCircuit").addEventListener("click", () => {
  const blob = new Blob([JSON.stringify(circuit, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "spark-circuit.json";
  anchor.click();
  URL.revokeObjectURL(url);
});
$("resetCircuit").addEventListener("click", () => {
  circuit = createExampleCircuit();
  showWarnings([]);
  renderComponents();
  updateStatus("Example circuit restored.");
});

function syncModeControls() {
  const mode = $("analysisMode").value;
  document.querySelectorAll(".ac-control").forEach(el => { el.hidden = mode !== "ac"; });
  document.querySelectorAll(".transient-control").forEach(el => { el.hidden = mode !== "transient"; });
  $("plotCaption").textContent = mode === "dc" ? "DC node voltages" : mode === "ac" ? "Output magnitude across frequency" : "Output voltage against time";
}
$("analysisMode").addEventListener("change", syncModeControls);

function makeFrequencyList(start, stop, points) {
  if (!(start > 0 && stop > start)) throw new RangeError("Stop frequency must be greater than a positive start frequency.");
  const count = Math.round(Math.max(5, Math.min(120, points)));
  return Array.from({ length: count }, (_, index) => start * Math.pow(stop / start, index / (count - 1)));
}
function selectedComponent() {
  return circuit.components.find(component => component.id === $("outputComponent").value) || circuit.components[0];
}
function setSummary(voltage, current, power) {
  $("summaryMetrics").innerHTML =
    '<div><span>OUTPUT VOLTAGE</span><strong>' + esc(voltage) + '</strong></div>' +
    '<div><span>OUTPUT CURRENT</span><strong>' + esc(current) + '</strong></div>' +
    '<div><span>OUTPUT POWER</span><strong>' + esc(power) + '</strong></div>';
}
function renderTable(rows, mode) {
  const head = $("resultHead");
  const body = $("resultRows");
  head.innerHTML = mode === "ac"
    ? "<tr><th>Component</th><th>|Voltage| peak</th><th>|Current| peak</th><th>Avg. power</th></tr>"
    : "<tr><th>Component</th><th>Voltage</th><th>Current</th><th>Power</th></tr>";
  body.replaceChildren();
  for (const row of rows) {
    const tr = document.createElement("tr");
    const values = mode === "ac"
      ? [row.name || row.id, engineering(row.voltageMagnitude, "V"), engineering(row.currentMagnitude, "A"), engineering(row.power, "W")]
      : [row.name || row.id, engineering(row.voltage, "V"), engineering(row.current, "A"), engineering(row.power, "W")];
    values.forEach(value => { const td = document.createElement("td"); td.textContent = value; tr.append(td); });
    body.append(tr);
  }
}
function renderNodes(nodes, mode = "dc") {
  const host = $("nodeResults");
  host.replaceChildren();
  for (const [node, value] of Object.entries(nodes || {})) {
    const chip = document.createElement("span");
    chip.className = "node-chip";
    chip.textContent = mode === "ac"
      ? node + " · " + engineering(value.magnitude, "V") + " ∠ " + value.phase.toFixed(1) + "°"
      : node + " · " + engineering(value, "V");
    host.append(chip);
  }
}
function drawPlot(points, xKey, yKey, options = {}) {
  const canvas = $("plot");
  const width = Math.max(320, canvas.clientWidth || 600);
  const height = Math.max(220, canvas.clientHeight || 300);
  const ratio = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  const ctx = canvas.getContext("2d");
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = "#fbfcfa";
  ctx.fillRect(0, 0, width, height);
  const left = 58, right = 18, top = 18, bottom = 42;
  const plotW = width - left - right, plotH = height - top - bottom;
  const xs = points.map(point => Number(point[xKey]));
  const ys = points.map(point => Number(point[yKey]));
  if (!points.length || ys.some(value => !Number.isFinite(value))) return;
  let minX = Math.min(...xs), maxX = Math.max(...xs);
  let minY = Math.min(0, ...ys), maxY = Math.max(0, ...ys);
  if (options.logX) { minX = Math.log10(minX); maxX = Math.log10(maxX); }
  if (minX === maxX) maxX = minX + 1;
  if (minY === maxY) { minY -= 1; maxY += 1; }
  const pad = (maxY - minY) * .08;
  minY -= pad; maxY += pad;
  const mapX = value => left + ((options.logX ? Math.log10(value) : value) - minX) / (maxX - minX) * plotW;
  const mapY = value => top + (maxY - value) / (maxY - minY) * plotH;
  ctx.font = "10px monospace";
  ctx.textAlign = "right";
  ctx.fillStyle = "#849187";
  for (let i = 0; i <= 5; i++) {
    const y = top + plotH * i / 5;
    const value = maxY - (maxY - minY) * i / 5;
    ctx.strokeStyle = "#e5ebe4";
    ctx.beginPath(); ctx.moveTo(left, y); ctx.lineTo(left + plotW, y); ctx.stroke();
    ctx.fillText(value.toPrecision(3), left - 8, y + 3);
  }
  for (let i = 0; i <= 5; i++) {
    const x = left + plotW * i / 5;
    ctx.strokeStyle = "#edf1ec";
    ctx.beginPath(); ctx.moveTo(x, top); ctx.lineTo(x, top + plotH); ctx.stroke();
    const raw = options.logX ? Math.pow(10, minX + (maxX - minX) * i / 5) : minX + (maxX - minX) * i / 5;
    ctx.textAlign = "center";
    ctx.fillText(options.xFormat ? options.xFormat(raw) : raw.toPrecision(3), x, height - 15);
  }
  ctx.strokeStyle = "#23834f";
  ctx.lineWidth = 2.4;
  ctx.lineJoin = "round";
  ctx.beginPath();
  points.forEach((point, index) => {
    const x = mapX(Number(point[xKey]));
    const y = mapY(Number(point[yKey]));
    if (index === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  });
  ctx.stroke();
  ctx.fillStyle = "#23834f";
  points.forEach((point, index) => {
    if (points.length > 70 && index % Math.ceil(points.length / 30) !== 0) return;
    ctx.beginPath(); ctx.arc(mapX(Number(point[xKey])), mapY(Number(point[yKey])), 2.4, 0, Math.PI * 2); ctx.fill();
  });
  ctx.save();
  ctx.translate(15, top + plotH / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.textAlign = "center";
  ctx.fillStyle = "#738176";
  ctx.fillText(options.yLabel || "Voltage (V)", 0, 0);
  ctx.restore();
  ctx.textAlign = "center";
  ctx.fillStyle = "#738176";
  ctx.fillText(options.xLabel || "Time (s)", left + plotW / 2, height - 1);
}
function nearestByFrequency(points, target) {
  return points.reduce((best, item) => Math.abs(Math.log(item.frequency / target)) < Math.abs(Math.log(best.frequency / target)) ? item : best, points[0]);
}

function runAnalysis() {
  $("analysisError").hidden = true;
  const mode = $("analysisMode").value;
  const output = selectedComponent();
  if (!output) { $("analysisError").hidden = false; $("analysisError").textContent = "Add a component before running analysis."; return; }
  try {
    if (mode === "dc") {
      const result = solveDC(circuit);
      const row = result.components.find(item => item.id === output.id);
      setSummary(engineering(row.voltage, "V"), engineering(row.current, "A"), engineering(row.power, "W"));
      renderTable(result.components, "dc");
      renderNodes(result.nodes);
      const nodePoints = Object.entries(result.nodes).map(([node, voltage], index) => ({ index: index + 1, voltage }));
      drawPlot(nodePoints, "index", "voltage", { xLabel: "Node index", yLabel: "Voltage (V)", xFormat: value => "N" + Math.round(value) });
      $("plotLegend").textContent = "Node voltage";
      $("plotRange").textContent = Object.keys(result.nodes).length + " nodes";
      $("plotCaption").textContent = "DC operating point · node potentials relative to ground";
      updateStatus("DC operating point solved. Positive component current flows from n1 to n2.");
    } else if (mode === "ac") {
      const frequencies = makeFrequencyList(Number($("startFrequency").value), Number($("stopFrequency").value), Number($("frequencyPoints").value));
      const results = solveAC(circuit, frequencies);
      const points = results.map(result => {
        const component = result.components.find(item => item.id === output.id);
        return { frequency: result.frequency, magnitude: component?.voltageMagnitude || 0 };
      });
      const center = nearestByFrequency(results, Math.sqrt(frequencies[0] * frequencies.at(-1)));
      const row = center.components.find(item => item.id === output.id);
      setSummary(engineering(row.voltageMagnitude, "V") + " peak", engineering(row.currentMagnitude, "A") + " peak", engineering(row.power, "W"));
      renderTable(center.components, "ac");
      renderNodes(center.nodes, "ac");
      drawPlot(points, "frequency", "magnitude", { logX: true, xLabel: "Frequency (Hz, log scale)", yLabel: "Output |V| peak (V)", xFormat: value => value >= 1000 ? (value / 1000).toFixed(1) + "k" : value.toFixed(1) });
      $("plotLegend").textContent = output.name + " voltage magnitude";
      $("plotRange").textContent = engineering(frequencies[0], "Hz") + " → " + engineering(frequencies.at(-1), "Hz");
      $("plotCaption").textContent = "Small-signal AC sweep · diode linearised around its DC bias point";
      updateStatus("AC sweep solved at " + frequencies.length + " logarithmically spaced frequencies. Phasor magnitudes are peak values.");
    } else {
      const result = simulateTransient(circuit, {
        duration: Number($("duration").value),
        dt: Number($("timeStep").value),
        outputComponent: output.id
      });
      const final = result.samples.at(-1);
      const row = final.components.find(item => item.id === output.id);
      setSummary(engineering(row.voltage, "V"), engineering(row.current, "A"), engineering(row.power, "W"));
      renderTable(final.components, "dc");
      renderNodes(final.nodes);
      const points = result.samples.map(sample => ({ time: sample.time, voltage: sample.outputVoltage }));
      drawPlot(points, "time", "voltage", { xLabel: "Time (s)", yLabel: output.name + " voltage (V)", xFormat: value => value.toExponential(1) });
      $("plotLegend").textContent = output.name + " voltage";
      $("plotRange").textContent = result.samples.length + " samples · Δt " + result.dt.toExponential(2) + " s";
      $("plotCaption").textContent = "Transient response · backward-Euler integration";
      updateStatus("Transient simulation completed: " + result.samples.length + " time points. Inspect the final values and waveform.");
    }
    plotState = { mode };
  } catch (error) {
    $("analysisError").hidden = false;
    $("analysisError").textContent = error.message || "The circuit could not be solved.";
    updateStatus("Analysis stopped. Correct the circuit or check the connections and values.");
    $("summaryMetrics").innerHTML = '<div><span>OUTPUT VOLTAGE</span><strong>—</strong></div><div><span>OUTPUT CURRENT</span><strong>—</strong></div><div><span>OUTPUT POWER</span><strong>—</strong></div>';
  }
}
$("runAnalysis").addEventListener("click", runAnalysis);
window.addEventListener("resize", () => { if (plotState) runAnalysis(); });

try {
  const saved = localStorage.getItem(STORAGE_KEY);
  if (saved) {
    const parsed = JSON.parse(saved);
    if (Array.isArray(parsed.components) && parsed.components.length) circuit = parsed;
  }
} catch { /* Keep the bundled example when saved data is unavailable. */ }
renderComponents();
syncModeControls();
updateStatus("Ready. The example circuit is loaded; verify its assumptions and run an analysis.");
