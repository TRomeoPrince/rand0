import {
  COMPONENT_TYPES, DEFAULT_DIODE, createExampleCircuit, parseEngineeringValue,
  parseCircuitDescription, solveDC, solveAC, simulateTransient
} from "./engine.mjs";
import { analyzeRLCDescription } from "./tutor.mjs";
import { DEFAULT_BJT, analyzeBJTCommonEmitterBias, generateBJTOutputCharacteristics } from "./bjt.mjs";
import { layoutCircuit, connectTerminals, disconnectTerminal } from "./editor.mjs";

const $ = id => document.getElementById(id);
const STORAGE_KEY = "spark-circuit-studio-v1";
let circuit = createExampleCircuit();
let imageUrl = null;
let plotState = null;
let lastAnalysis = null;
let editorMode = "move";
let pendingTerminal = null;
let selectedComponentId = null;
let dragState = null;
let suppressSchematicClick = false;

const meta = {
  resistor: { label: "RES", unit: "Ω", expected: "ohm", default: 1000 },
  capacitor: { label: "CAP", unit: "F", expected: "f", default: 10e-6 },
  inductor: { label: "IND", unit: "H", expected: "h", default: 0.1 },
  diode: { label: "DIODE", unit: "MODEL", expected: "", default: 0 },
  vsource: { label: "V SRC", unit: "V", expected: "v", default: 12 },
  isource: { label: "I SRC", unit: "A", expected: "a", default: 0.001 },
  opamp: { label: "OPAMP", unit: "A/V", expected: "", default: 100000 },
  bjt: { label: "BJT", unit: "βF", expected: "", default: 100 }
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
  const prefix = ({ resistor: "R", capacitor: "C", inductor: "L", diode: "D", vsource: "V", isource: "I", opamp: "U", bjt: "Q" })[type];
  let i = 1;
  while (circuit.components.some(component => component.id === prefix + i)) i++;
  return prefix + i;
}
function updateStatus(message) { $("analysisStatus").textContent = message; }

function renderComponents() {
  lastAnalysis = null;
  $("exportReport").disabled = true;
  const host = $("componentList");
  host.replaceChildren();
  for (const component of circuit.components) {
    if (component.type === "bjt") {
      component.betaF = Number(component.betaF ?? component.value ?? DEFAULT_BJT.betaF);
      component.value = component.betaF;
    }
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
    if (component.type === "bjt") {
      const extra = document.createElement("div");
      extra.className = "component-meta";
      extra.style.cssText = "grid-column:2 / -1;display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding:2px 0 0";
      extra.innerHTML =
        '<label>BASE NODE <input data-field="base" aria-label="Base node" value="' + esc(component.base || "BASE") + '" style="width:82px"></label>' +
        '<label>TYPE <select data-field="polarity" aria-label="BJT polarity" style="padding:6px;border:1px solid #e1e8e0;border-radius:6px;background:#f8faf7;font-size:10px"><option value="NPN">NPN</option><option value="PNP">PNP</option></select></label>' +
        '<label>IS (A) <input data-field="Is" aria-label="BJT saturation current" type="number" min="0" step="any" value="' + esc(component.Is ?? DEFAULT_BJT.Is) + '" style="width:105px"></label>' +
        '<label>VT (V) <input data-field="Vt" aria-label="BJT thermal voltage" type="number" min="0" step="any" value="' + esc(component.Vt ?? DEFAULT_BJT.Vt) + '" style="width:88px"></label>' +
        '<label>βR <input data-field="betaR" aria-label="Reverse current gain" type="number" min="0.01" step="any" value="' + esc(component.betaR ?? DEFAULT_BJT.betaR) + '" style="width:65px"></label>';
      extra.querySelector('[data-field="polarity"]').value = component.polarity || "NPN";
      row.append(extra);
    }
    if (component.type === "opamp") {
      const extra = document.createElement("div");
      extra.className = "component-meta";
      extra.style.cssText = "grid-column:2 / -1;display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding:2px 0 0";
      extra.innerHTML = '<label>NON-INVERTING (+) <input data-field="nonInv" aria-label="Non-inverting input node" value="' + esc(component.nonInv || "VIN") + '" style="width:88px"></label><label>INVERTING (−) <input data-field="inv" aria-label="Inverting input node" value="' + esc(component.inv || "0") + '" style="width:88px"></label>';
      row.append(extra);
    }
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
  circuit = layoutCircuit(circuit);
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
  const components = circuit.components;
  const terminalsByNode = new Map();
  const pinPosition = (component,pin) => {
    if(component.type==="bjt"){
      if(pin==="base")return {x:Number(component.x)-58,y:Number(component.y)};
      if(pin==="n1")return {x:Number(component.x)+58,y:Number(component.y)-18};
      if(pin==="n2")return {x:Number(component.x)+58,y:Number(component.y)+18};
    }
    if(component.type==="opamp"){
      if(pin==="nonInv")return {x:Number(component.x)-58,y:Number(component.y)-15};
      if(pin==="inv")return {x:Number(component.x)-58,y:Number(component.y)+15};
      if(pin==="n1")return {x:Number(component.x)+58,y:Number(component.y)};
      if(pin==="n2")return {x:Number(component.x),y:Number(component.y)+42};
    }
    return {x:Number(component.x)+(pin==="n1"?-58:58),y:Number(component.y)};
  };
  for (const component of components) {
    const pins=component.type==="opamp"?["n1","n2","nonInv","inv"]:component.type==="bjt"?["base","n1","n2"]:["n1","n2"];
    for (const pin of pins) {
      const node=String(component[pin]??"");
      if(!terminalsByNode.has(node))terminalsByNode.set(node,[]);
      terminalsByNode.get(node).push({componentId:component.id,pin,...pinPosition(component,pin)});
    }
  }
  const nodes=[...terminalsByNode.keys()].sort((a,b)=>a.localeCompare(b));
  const maxX=Math.max(760,...components.map(component=>Number(component.x)+110));
  const maxY=Math.max(430,...components.map(component=>Number(component.y)+(component.type==="opamp"?150:95)));
  const width=maxX+70,height=maxY+40;
  let svg='<svg class="schematic-svg" viewBox="0 0 '+width+' '+height+'" role="application" aria-label="Editable circuit schematic">';
  svg+='<defs><pattern id="schematicGrid" width="20" height="20" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r="1" fill="#dce5db"/></pattern></defs>';
  svg+='<rect width="100%" height="100%" fill="url(#schematicGrid)"/>';
  nodes.forEach((node,index)=>{
    const terminals=terminalsByNode.get(node);
    if(terminals.length<2)return;
    const busY=24+index*16;
    const minX=Math.min(...terminals.map(item=>item.x));
    const maxNodeX=Math.max(...terminals.map(item=>item.x));
    svg+='<path class="net-wire" d="M'+minX+' '+busY+'H'+maxNodeX+'"/>';
    for(const terminal of terminals){
      svg+='<path class="net-drop" d="M'+terminal.x+' '+busY+'V'+terminal.y+'"/>';
      svg+='<circle class="net-junction" cx="'+terminal.x+'" cy="'+busY+'" r="3"/>';
    }
    svg+='<text class="net-label" x="'+(minX+5)+'" y="'+(busY-4)+'">'+esc(node==="0"?"GND / 0":node)+'</text>';
  });
  for(const component of components){
    const x=Number(component.x),y=Number(component.y);
    const selected=component.id===selectedComponentId?" is-selected":"";
    const label=component.name||component.id;
    const value=component.type==="diode"?(component.model||"Diode"):engineering(component.value,meta[component.type].unit,2);
    svg+='<g class="symbol-group'+selected+'" data-component="'+esc(component.id)+'" transform="translate('+x+' '+y+')" tabindex="0" role="button" aria-label="Move or select '+esc(label)+'">';
    if(component.type==="opamp"){
      svg+='<path class="component-lead" d="M-58 -15H-24 M-58 15H-24 M31 0H58 M0 28V42"/>';
    }else if(component.type==="bjt"){
      svg+='<path class="component-lead" d="M-58 0H-15 M15 -18L58 -18 M15 18L58 18"/>';
    }else{
      svg+='<line class="component-lead" x1="-58" y1="0" x2="-34" y2="0"/><line class="component-lead" x1="34" y1="0" x2="58" y2="0"/>';
    }
    if(component.type==="resistor")svg+='<path class="part" d="M-34 0h6l5 -12l10 24l10 -24l10 24l5 -12h6"/>';
    else if(component.type==="capacitor")svg+='<path class="part" d="M-7 -19v38 M7 -19v38"/>';
    else if(component.type==="inductor")svg+='<path class="part" d="M-34 0a8 8 0 0 1 16 0a8 8 0 0 1 16 0a8 8 0 0 1 16 0"/>';
    else if(component.type==="diode")svg+='<path class="part" d="M-19 -15L8 0L-19 15Z M13 -18V18"/>';
    else if(component.type==="vsource"||component.type==="isource"){
      svg+='<circle class="part" cx="0" cy="0" r="19"/>';
      if(component.type==="vsource")svg+='<path class="source-mark" d="M-5 -7h10 M0 -12v10 M-5 8h10"/>';
      else svg+='<path class="source-mark" d="M0 10V-9 M-6 -3L0 -9L6 -3"/>';
    }else if(component.type==="opamp"){
      svg+='<path class="part" d="M-24 -28L31 0L-24 28Z"/><path class="source-mark" d="M-19 -13h9 M-14 -18v10 M-19 14h9"/>';
    }else if(component.type==="bjt"){
      svg+='<circle class="part" cx="0" cy="0" r="31"/><path class="part" d="M-14 -23V23 M-58 0H-14 M-14 -12L18 -27 M-14 12L18 27"/>';
      svg+=component.polarity==="PNP"
        ? '<path class="source-mark" d="M7 24L18 27 M7 24L10 35"/>'
        : '<path class="source-mark" d="M18 27L7 24 M18 27L15 16"/>';
    }
    svg+='<text class="symbol-name" x="0" y="-43">'+esc(label)+'</text>';
    svg+='<text class="symbol-value" x="0" y="'+(component.type==="opamp"?65:component.type==="bjt"?58:43)+'">'+esc(value)+'</text>';
    const pins=component.type==="opamp"?["nonInv","inv","n1","n2"]:component.type==="bjt"?["base","n1","n2"]:["n1","n2"];
    for(const pin of pins){
      const pos=pinPosition(component,pin);
      const tx=pos.x-x,ty=pos.y-y;
      const isPending=pendingTerminal?.componentId===component.id&&pendingTerminal?.pin===pin;
      const pinLabel=component.type==="opamp"?({nonInv:"+",inv:"−",n1:"OUT",n2:"REF"})[pin]:component.type==="bjt"?({base:"B",n1:"C",n2:"E"})[pin]:pin;
      svg+='<circle class="terminal'+(isPending?' is-pending':'')+'" data-terminal="true" data-component="'+esc(component.id)+'" data-pin="'+pin+'" cx="'+tx+'" cy="'+ty+'" r="6"><title>'+esc(pin+' · node '+String(component[pin]??""))+'</title></circle>';
      svg+='<text class="pin-label" x="'+tx+'" y="'+(ty+17)+'">'+pinLabel+'</text>';
    }
    svg+='</g>';
  }
  svg+='</svg>';
  $("schematic").innerHTML=svg;
  $("schematic").setAttribute("aria-label","Interactive schematic with "+components.length+" components and "+nodes.length+" electrical nets");
}

function addComponent(type, position = null) {
  const id = newId(type);
  const component = { id, name: id, type, n1: "VIN", n2: "0", value: meta[type].default };
  if (type === "diode") Object.assign(component, DEFAULT_DIODE, { model: "1N4007" });
  if (type === "vsource") Object.assign(component, { waveform: "dc", frequency: 50, phase: 0, offset: 0, dc: 12 });
  if (type === "isource") Object.assign(component, { waveform: "dc", frequency: 50, phase: 0, offset: 0 });
  if (type === "opamp") Object.assign(component, { n1: "VOUT", n2: "0", nonInv: "VIN", inv: "0", gain: 100000 });
  if (type === "bjt") Object.assign(component, { n1: "COLLECTOR", base: "BASE", n2: "EMITTER", polarity: "NPN", betaF: 100, betaR: 1, Is: DEFAULT_BJT.Is, Vt: DEFAULT_BJT.Vt, gmin: DEFAULT_BJT.gmin, value: 100 });
  if (position && Number.isFinite(position.x) && Number.isFinite(position.y)) {
    component.x = Math.max(90, Math.round(position.x / 20) * 20);
    component.y = Math.max(130, Math.round(position.y / 20) * 20);
  }
  circuit.components.push(component);
  renderComponents();
  updateStatus(id + " added. Set its node connections and value before running the solver.");
}

$("addComponent").addEventListener("click", () => addComponent($("newType").value));

function schematicPoint(event) {
  const svg = $("schematic").querySelector("svg");
  if (!svg) return { x: 0, y: 0 };
  const point = svg.createSVGPoint();
  point.x = event.clientX;
  point.y = event.clientY;
  const matrix = svg.getScreenCTM();
  return matrix ? point.matrixTransform(matrix.inverse()) : { x: 0, y: 0 };
}

function setEditorMode(mode) {
  editorMode = mode;
  pendingTerminal = null;
  const buttons = { move: "moveTool", wire: "wireTool", disconnect: "disconnectTool" };
  for (const [key, id] of Object.entries(buttons)) {
    const active = key === mode;
    $(id).classList.toggle("active", active);
    $(id).setAttribute("aria-pressed", String(active));
  }
  $("schematic").classList.toggle("mode-wire", mode === "wire");
  $("schematic").classList.toggle("mode-disconnect", mode === "disconnect");
  $("schematicHint").textContent = mode === "move"
    ? "Move mode: drag a component to reposition it. Select Wire to join two terminals, or Disconnect to split a terminal from its net."
    : mode === "wire"
      ? (pendingTerminal ? "Now click a second terminal to connect it to " + pendingTerminal.componentId + "." + pendingTerminal.pin + "." : "Wire mode: click one terminal, then click a second terminal. The two complete nets will be joined.")
      : "Disconnect mode: click a terminal to separate it from its current electrical net.";
  renderSchematic();
}

$("moveTool").addEventListener("click", () => setEditorMode("move"));
$("wireTool").addEventListener("click", () => setEditorMode("wire"));
$("disconnectTool").addEventListener("click", () => setEditorMode("disconnect"));
$("autoLayout").addEventListener("click", () => {
  circuit = layoutCircuit(circuit, { force: true });
  renderSchematic();
  updateStatus("Schematic components arranged automatically. Your electrical connections are unchanged.");
});

const schematicHost = $("schematic");
const palette = $("componentPalette");
palette.addEventListener("dragstart", event => {
  const button = event.target.closest("[data-component-type]");
  if (!button) return;
  event.dataTransfer.setData("application/x-spark-component", button.dataset.componentType);
  event.dataTransfer.effectAllowed = "copy";
});
schematicHost.addEventListener("dragover", event => {
  event.preventDefault();
  event.dataTransfer.dropEffect = "copy";
  schematicHost.classList.add("drag-ready");
});
schematicHost.addEventListener("dragleave", event => {
  if (!schematicHost.contains(event.relatedTarget)) schematicHost.classList.remove("drag-ready");
});
schematicHost.addEventListener("drop", event => {
  event.preventDefault();
  schematicHost.classList.remove("drag-ready");
  const type = event.dataTransfer.getData("application/x-spark-component");
  if (!COMPONENT_TYPES.includes(type)) return;
  addComponent(type, schematicPoint(event));
});
schematicHost.addEventListener("pointerdown", event => {
  if (editorMode !== "move" || event.target.closest(".terminal")) return;
  const group = event.target.closest(".symbol-group");
  if (!group) return;
  const component = circuit.components.find(item => item.id === group.dataset.component);
  if (!component) return;
  const point = schematicPoint(event);
  selectedComponentId = component.id;
  dragState = {
    componentId: component.id,
    offsetX: Number(component.x) - point.x,
    offsetY: Number(component.y) - point.y,
    moved: false
  };
  schematicHost.setPointerCapture(event.pointerId);
  renderSchematic();
});
schematicHost.addEventListener("pointermove", event => {
  if (!dragState) return;
  const component = circuit.components.find(item => item.id === dragState.componentId);
  if (!component) return;
  const point = schematicPoint(event);
  const nextX = Math.max(90, Math.round((point.x + dragState.offsetX) / 20) * 20);
  const nextY = Math.max(130, Math.round((point.y + dragState.offsetY) / 20) * 20);
  if (nextX !== component.x || nextY !== component.y) {
    component.x = nextX;
    component.y = nextY;
    dragState.moved = true;
    renderSchematic();
  }
});
function finishSchematicDrag() {
  if (dragState?.moved) {
    suppressSchematicClick = true;
    updateStatus(dragState.componentId + " repositioned. Electrical connectivity is unchanged.");
  }
  dragState = null;
}
schematicHost.addEventListener("pointerup", finishSchematicDrag);
schematicHost.addEventListener("pointercancel", finishSchematicDrag);

schematicHost.addEventListener("click", event => {
  if (suppressSchematicClick) {
    suppressSchematicClick = false;
    return;
  }
  const terminal = event.target.closest(".terminal");
  if (terminal) {
    const selected = { componentId: terminal.dataset.component, pin: terminal.dataset.pin };
    if (editorMode === "wire") {
      if (!pendingTerminal) {
        pendingTerminal = selected;
        $("schematicHint").textContent = "Now click a second terminal to connect it to " + selected.componentId + "." + selected.pin + ".";
        renderSchematic();
        return;
      }
      try {
        const result = connectTerminals(circuit, pendingTerminal, selected);
        circuit = result.circuit;
        pendingTerminal = null;
        renderComponents();
        setEditorMode("wire");
        updateStatus(result.changed ? "Terminals connected on net " + result.node + ". The solver now uses the merged connection." : "Those terminals are already on net " + result.node + ".");
        toast(result.changed ? "Electrical connection created." : "Those terminals are already connected.");
      } catch (error) {
        pendingTerminal = null;
        renderSchematic();
        toast(error.message);
      }
    } else if (editorMode === "disconnect") {
      try {
        const result = disconnectTerminal(circuit, selected);
        circuit = result.circuit;
        renderComponents();
        updateStatus(selected.componentId + "." + selected.pin + " separated from " + result.previousNode + " onto " + result.node + ".");
        toast("Terminal disconnected.");
      } catch (error) {
        toast(error.message);
      }
    } else {
      selectedComponentId = selected.componentId;
      renderSchematic();
    }
    return;
  }
  const group = event.target.closest(".symbol-group");
  if (group && editorMode === "move") {
    selectedComponentId = group.dataset.component;
    renderSchematic();
  }
});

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
      if (component.type === "opamp") component.gain = component.value;
      if (component.type === "bjt") component.betaF = component.value;
      if (component.type === "vsource" && component.waveform === "dc") component.dc = component.value;
    }
    else if (field === "frequency") component.frequency = Number(input.value);
    else if (field === "Is" || field === "Vt" || field === "betaR") {
      component[field] = Number(input.value);
      if (!(component[field] > 0 && Number.isFinite(component[field]))) throw new RangeError(field + " must be a positive finite number.");
    }
    else if (field === "polarity") component.polarity = input.value;
    else if (field === "base") component.base = input.value.trim().toUpperCase();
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

$("tutorRLC").addEventListener("click", () => {
  const box = $("tutorResults");
  try {
    const result = analyzeRLCDescription($("description").value);
    const fmt = value => Number(value).toLocaleString("en", { maximumFractionDigits: 5 });
    box.innerHTML = '<h3>RLC working · ' + esc(result.topology) + ' topology</h3>' +
      '<p>Equivalent R = <strong>' + esc(engineering(result.values.R,"Ω")) + '</strong> · L = <strong>' + esc(engineering(result.values.L,"H")) + '</strong> · C = <strong>' + esc(engineering(result.values.C,"F")) + '</strong></p>' +
      '<ol>' + result.steps.map(step => '<li><strong>' + esc(step.title) + '</strong><code>' + esc(step.formula) + '</code><p>' + esc(step.working) + '</p></li>').join("") + '</ol>' +
      '<p><strong>Results:</strong> f₀ = ' + esc(fmt(result.results.f0)) + ' Hz · |Z| = ' + esc(engineering(result.results.impedance,"Ω")) +
      ' · I = ' + esc(engineering(result.results.currentPeak,"A")) + ' peak (' + esc(engineering(result.results.currentRms,"A")) + ' RMS) · φ = ' + esc(fmt(result.results.phaseDeg)) +
      '° · PF = ' + esc(fmt(result.results.powerFactor)) + ' · Q = ' + esc(fmt(result.results.qFactor)) + ' · BW = ' + esc(engineering(result.results.bandwidth,"Hz")) +
      ' · P = ' + esc(engineering(result.results.realPower,"W")) + '</p>' +
      '<div class="tutor-warnings"><strong>Assumptions to verify</strong><ul>' + result.warnings.map(w => '<li>' + esc(w) + '</li>').join("") + '</ul></div>';
    box.hidden = false;
    updateStatus("Offline RLC tutor completed. Review the assumptions and compare with Circuit Studio.");
  } catch (error) {
    box.hidden = false;
    box.textContent = error.message || "This description could not be analysed.";
    toast(error.message);
  }
});


let lastBjtBiasOptions = null;
let lastBjtBiasResult = null;

function readBjtBiasOptions() {
  return {
    biasType: $("bjtBiasType").value,
    polarity: $("bjtPolarity").value,
    VCC: parseEngineeringValue($("bjtVCC").value, "v"),
    R1: parseEngineeringValue($("bjtR1").value, "ohm"),
    R2: parseEngineeringValue($("bjtR2").value, "ohm"),
    RC: parseEngineeringValue($("bjtRC").value, "ohm"),
    RE: parseEngineeringValue($("bjtRE").value, "ohm"),
    beta: Number($("bjtBeta").value),
    VBE: parseEngineeringValue($("bjtVBE").value, "v"),
    VCEsat: parseEngineeringValue($("bjtVCEsat").value, "v")
  };
}

function syncBJTCalculatorControls() {
  const divider = $("bjtBiasType").value === "voltage-divider";
  $("bjtR2Field").hidden = !divider;
  $("bjtR1Label").textContent = divider ? "Upper divider R1 (Ω)" : "Base resistor RB (Ω)";
}
$("bjtBiasType").addEventListener("change", syncBJTCalculatorControls);
syncBJTCalculatorControls();

function calculateBjtBias() {
  $("bjtBiasError").hidden = true;
  try {
    const options = readBjtBiasOptions();
    const result = analyzeBJTCommonEmitterBias(options);
    lastBjtBiasOptions = options;
    lastBjtBiasResult = result;
    const qVoltageLabel = result.polarity === "PNP" ? "VEC" : "VCE";
    $("bjtBiasMetrics").innerHTML =
      '<div><span>THEVENIN VOLTAGE</span><strong>' + esc(engineering(result.VTH, "V")) + '</strong></div>' +
      '<div><span>THEVENIN RESISTANCE</span><strong>' + esc(engineering(result.RTH, "Ω")) + '</strong></div>' +
      '<div><span>BASE CURRENT</span><strong>' + esc(engineering(result.IB, "A")) + '</strong></div>' +
      '<div><span>COLLECTOR CURRENT</span><strong>' + esc(engineering(result.IC, "A")) + '</strong></div>' +
      '<div><span>' + qVoltageLabel + '</span><strong>' + esc(engineering(result.VCE, "V")) + '</strong></div>' +
      '<div><span>OPERATING REGION</span><strong class="region-text ' + esc(result.region) + '">' + esc(result.region.replace("-", " ")) + '</strong></div>';
    $("bjtBiasSteps").innerHTML =
      '<h3>Calculation working</h3><ol>' + result.steps.map(step =>
        '<li><strong>' + esc(step.title) + '</strong><code>' + esc(step.formula) + '</code><p>' + esc(step.working) + '</p></li>'
      ).join("") + '</ol>' +
      '<p class="bjt-detail-line">VB = ' + esc(engineering(result.VB, "V")) + ' · VE = ' + esc(engineering(result.VE, "V")) +
      ' · VC = ' + esc(engineering(result.VC, "V")) + ' · IE = ' + esc(engineering(result.IE, "A")) +
      ' · Forced β = ' + esc(Number.isFinite(result.betaForced) ? result.betaForced.toFixed(2) : "—") + '</p>' +
      '<p class="bjt-detail-line">Model assumptions: ' + result.assumptions.map(esc).join(" · ") + '.</p>';
    $("bjtBiasResults").hidden = false;
    updateStatus("BJT bias calculation completed using the exact Thevenin equivalent.");
    return { options, result };
  } catch (error) {
    $("bjtBiasError").hidden = false;
    $("bjtBiasError").textContent = error.message || "The BJT bias values could not be analysed.";
    throw error;
  }
}
$("calculateBjtBias").addEventListener("click", () => {
  try { calculateBjtBias(); toast("BJT Q-point calculated."); } catch (error) { toast(error.message); }
});

function loadBjtCircuit() {
  let calculated;
  try { calculated = calculateBjtBias(); } catch (error) { toast(error.message); return; }
  const { options, result } = calculated;
  const pnp = options.polarity === "PNP";
  const Vt = DEFAULT_BJT.Vt;
  const Is = result.IC > 0
    ? Math.max(1e-20, result.IC / (Math.exp(Math.min(options.VBE / Vt, 40)) - 1))
    : DEFAULT_BJT.Is;
  const components = [
    { id: "V1", type: "vsource", name: "VCC", n1: "VCC", n2: "0", value: options.VCC, waveform: "dc", dc: options.VCC },
    { id: "R1", type: "resistor", name: "R1 / RB", n1: pnp && options.biasType !== "voltage-divider" ? "BASE" : "VCC", n2: pnp && options.biasType !== "voltage-divider" ? "0" : "BASE", value: options.R1 },
    ...(options.biasType === "voltage-divider" ? [{ id: "R2", type: "resistor", name: "R2", n1: "BASE", n2: "0", value: options.R2 }] : []),
    { id: "RC", type: "resistor", name: "RC", n1: pnp ? "COLLECTOR" : "VCC", n2: pnp ? "0" : "COLLECTOR", value: options.RC },
    { id: "RE", type: "resistor", name: "RE", n1: pnp ? "VCC" : "EMITTER", n2: pnp ? "EMITTER" : "0", value: options.RE },
    { id: "Q1", type: "bjt", name: "Q1", n1: "COLLECTOR", base: "BASE", n2: "EMITTER",
      polarity: options.polarity, betaF: options.beta, betaR: DEFAULT_BJT.betaR,
      Is, Vt, gmin: DEFAULT_BJT.gmin, value: options.beta }
  ];
  circuit = {
    title: (pnp ? "PNP" : "NPN") + " common-emitter bias circuit",
    description: "Loaded from the SPARK BJT Q-point worksheet. The Ebers-Moll saturation current is calibrated to the specified VBE for a close comparison.",
    components
  };
  $("description").value = (pnp ? "PNP" : "NPN") + " common-emitter amplifier with " + options.VCC + " V supply, beta " + options.beta + ", collector resistor " + options.RC + " ohm and emitter resistor " + options.RE + " ohm.";
  showWarnings([
    "The worksheet result uses the stated constant VBE and fixed-beta approximation.",
    "The circuit solver uses an Ebers-Moll model whose Is was calibrated to the worksheet's VBE and Q-point. Small differences are expected because the device model solves both junctions nonlinearly.",
    "Confirm the PNP/NPN supply and divider orientation in the schematic before interpreting the result."
  ]);
  renderComponents();
  $("analysisMode").value = "dc";
  syncModeControls();
  updateStatus("BJT bias network loaded into the editable circuit solver.");
  runAnalysis();
}
$("loadBjtBiasCircuit").addEventListener("click", loadBjtCircuit);

function drawBJTCharacteristics(data) {
  const canvas = $("bjtCurvePlot");
  const width = Math.max(320, canvas.clientWidth || 640);
  const height = Math.max(220, canvas.clientHeight || 300);
  const ratio = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  const ctx = canvas.getContext("2d");
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = "#fbfcfa";
  ctx.fillRect(0, 0, width, height);
  const left = 66, right = 22, top = 18, bottom = 45;
  const plotW = width - left - right, plotH = height - top - bottom;
  const maxCurrent = Math.max(0.001, ...data.curves.flatMap(curve => curve.samples.map(point => point.ic * 1000))) * 1.12;
  const mapX = value => left + value / data.vceMax * plotW;
  const mapY = value => top + (maxCurrent - value) / maxCurrent * plotH;
  ctx.font = "10px monospace";
  ctx.textAlign = "right";
  ctx.fillStyle = "#849187";
  for (let i = 0; i <= 5; i++) {
    const y = top + plotH * i / 5;
    const current = maxCurrent * (1 - i / 5);
    ctx.strokeStyle = "#e5ebe4";
    ctx.beginPath(); ctx.moveTo(left, y); ctx.lineTo(left + plotW, y); ctx.stroke();
    ctx.fillText(current.toFixed(2), left - 8, y + 3);
  }
  for (let i = 0; i <= 5; i++) {
    const x = left + plotW * i / 5;
    ctx.strokeStyle = "#edf1ec";
    ctx.beginPath(); ctx.moveTo(x, top); ctx.lineTo(x, top + plotH); ctx.stroke();
    ctx.textAlign = "center";
    ctx.fillText((data.vceMax * i / 5).toFixed(1), x, height - 15);
  }
  const palette = ["#7a8f7b", "#28784b", "#b37a38", "#477ca7", "#8b6aa8", "#b45d54"];
  data.curves.forEach((curve, index) => {
    ctx.strokeStyle = palette[index % palette.length];
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    curve.samples.forEach((point, pointIndex) => {
      const x = mapX(point.vce), y = mapY(point.ic * 1000);
      if (pointIndex === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.stroke();
    ctx.fillStyle = palette[index % palette.length];
    ctx.textAlign = "left";
    const last = curve.samples.at(-1);
    ctx.fillText((curve.baseCurrent * 1e6).toFixed(0) + " µA", mapX(last.vce) - 44, mapY(last.ic * 1000) - 5);
  });
  ctx.save();
  ctx.translate(16, top + plotH / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.textAlign = "center";
  ctx.fillStyle = "#738176";
  ctx.fillText("Collector current IC (mA)", 0, 0);
  ctx.restore();
  ctx.textAlign = "center";
  ctx.fillStyle = "#738176";
  ctx.fillText("Collector-emitter voltage (V)", left + plotW / 2, height - 1);
}
$("plotBjtCurves").addEventListener("click", () => {
  try {
    const calculated = calculateBjtBias();
    const { options, result } = calculated;
    const Vt = DEFAULT_BJT.Vt;
    const Is = result.IC > 0
      ? Math.max(1e-20, result.IC / (Math.exp(Math.min(options.VBE / Vt, 40)) - 1))
      : DEFAULT_BJT.Is;
    const baseStep = Math.max(5e-6, result.IB || 10e-6);
    const curves = generateBJTOutputCharacteristics({
      polarity: options.polarity, betaF: options.beta, betaR: DEFAULT_BJT.betaR,
      Is, Vt, vceMax: options.VCC,
      baseCurrents: [0, 0.5 * baseStep, baseStep, 1.5 * baseStep, 2 * baseStep],
      points: 64
    });
    $("bjtCurvePanel").hidden = false;
    $("bjtCurveNote").textContent = "Ebers-Moll model · " + options.polarity + " · βF " + options.beta + " · base-current steps " +
      curves.curves.filter(curve => curve.baseCurrent > 0).map(curve => engineering(curve.baseCurrent, "A")).join(", ") +
      ". Early effect and high-level injection are not included.";
    drawBJTCharacteristics(curves);
    updateStatus("BJT output-characteristic curves generated from the Ebers-Moll model.");
  } catch (error) {
    $("bjtBiasError").hidden = false;
    $("bjtBiasError").textContent = error.message;
    toast(error.message);
  }
});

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
function renderBJTResults(transistors = []) {
  const host = $("transistorResults");
  host.replaceChildren();
  if (!transistors.length) { host.hidden = true; return; }
  host.hidden = false;
  for (const transistor of transistors) {
    const card = document.createElement("article");
    card.className = "transistor-result";
    const vceLabel = transistor.polarity === "PNP" ? "VEC" : "VCE";
    card.innerHTML =
      '<div class="transistor-result-heading"><strong>' + esc(transistor.name || transistor.id) + ' · ' + esc(transistor.polarity) + '</strong><span class="region-pill ' + esc(transistor.region) + '">' + esc(transistor.region.replace("-", " ")) + '</span></div>' +
      '<div class="transistor-result-grid">' +
      '<span>IC <b>' + esc(engineering(transistor.IC, "A")) + '</b></span>' +
      '<span>IB <b>' + esc(engineering(transistor.IB, "A")) + '</b></span>' +
      '<span>IE <b>' + esc(engineering(Math.abs(transistor.IE), "A")) + '</b></span>' +
      '<span>' + vceLabel + ' <b>' + esc(engineering(Math.abs(transistor.VCE), "V")) + '</b></span>' +
      '<span>VBE <b>' + esc(engineering(transistor.VBE, "V")) + '</b></span>' +
      '<span>Forced β <b>' + esc(Number.isFinite(transistor.betaForced) ? transistor.betaForced.toFixed(2) : "—") + '</b></span>' +
      '</div>';
    host.append(card);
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

function rememberAnalysis(mode, rows, nodes, details = {}) {
  lastAnalysis = {
    mode, generatedAt: new Date().toISOString(),
    circuit: JSON.parse(JSON.stringify(circuit)),
    rows: JSON.parse(JSON.stringify(rows)),
    nodes: JSON.parse(JSON.stringify(nodes)),
    details
  };
  $("exportReport").disabled = false;
}

function exportReport() {
  if (!lastAnalysis) { toast("Run an analysis before exporting a report."); return; }
  const report = lastAnalysis;
  const componentRows = report.circuit.components.map(component => {
    const value = component.type === "diode" ? (component.model || "Shockley diode") :
      component.type === "opamp" ? "Aol " + (component.gain ?? 100000) :
      component.type === "bjt" ? "βF " + (component.betaF ?? component.value) + "; βR " + (component.betaR ?? 1) + "; Is " + (component.Is ?? DEFAULT_BJT.Is) + " A" :
      String(component.value ?? "");
    const terminals = component.type === "opamp"
      ? "OUT " + component.n1 + " / REF " + component.n2 + " · + " + component.nonInv + " · − " + component.inv
      : component.type === "bjt"
        ? "C " + component.n1 + " / B " + component.base + " / E " + component.n2
        : component.n1 + " → " + component.n2;
    return '<tr><td>' + esc(component.name || component.id) + '</td><td>' + esc(component.type) +
      '</td><td>' + esc(terminals) + '</td><td>' + esc(value) + '</td></tr>';
  }).join("");
  const resultRows = report.rows.map(row => {
    const ac = report.mode === "AC sweep";
    const voltage = ac ? row.voltageMagnitude : row.voltage;
    const current = ac ? row.currentMagnitude : row.current;
    return '<tr><td>' + esc(row.name || row.id) + '</td><td>' + esc(engineering(voltage,"V")) +
      '</td><td>' + esc(engineering(current,"A")) + '</td><td>' + esc(engineering(row.power,"W")) + '</td></tr>';
  }).join("");
  const nodeRows = Object.entries(report.nodes).map(([node,value]) => {
    const ac = report.mode === "AC sweep";
    const text = ac ? engineering(value.magnitude,"V") + " ∠ " + Number(value.phase).toFixed(2) + "°" : engineering(value,"V");
    return '<tr><td>' + esc(node) + '</td><td>' + esc(text) + '</td></tr>';
  }).join("");
  const details = Object.entries(report.details).map(([key,value]) => '<li><strong>' + esc(key) + ':</strong> ' + esc(value) + '</li>').join("");
  const html = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>SPARK Engineering Report</title><style>' +
    'body{font:14px/1.6 Arial,sans-serif;color:#18251e;max-width:1000px;margin:36px auto;padding:0 24px}h1,h2{color:#1c7042}h1{font-size:30px}h2{margin-top:28px;font-size:18px}p,li{color:#46554b}table{width:100%;border-collapse:collapse;margin:12px 0 24px}th,td{border:1px solid #dce5dc;padding:8px;text-align:left;font-size:12px}th{background:#edf4ed}.meta{color:#738176;font-size:12px}.toolbar{position:sticky;top:0;padding:12px;background:#f3f6f1;border:1px solid #dce5dc}button{padding:9px 14px;border:0;border-radius:6px;background:#247b4b;color:#fff;font-weight:bold}@media print{body{margin:0;max-width:none}.toolbar{display:none}h2{break-after:avoid}table{break-inside:avoid}}' +
    '</style></head><body><div class="toolbar"><button onclick="window.print()">Print / Save as PDF</button></div>' +
    '<h1>SPARK · Engineering Report</h1><p class="meta">Generated ' + esc(report.generatedAt) + ' · Analysis: ' + esc(report.mode) + '</p>' +
    '<p>This report records the circuit model and the most recent successful analysis. It is an educational result, not a certified design verification.</p>' +
    '<h2>Circuit components and connections</h2><table><thead><tr><th>Component</th><th>Type</th><th>Terminals</th><th>Value / model</th></tr></thead><tbody>' + componentRows + '</tbody></table>' +
    '<h2>Calculated component results</h2><table><thead><tr><th>Component</th><th>Voltage</th><th>Current</th><th>Power</th></tr></thead><tbody>' + resultRows + '</tbody></table>' +
    '<h2>Node potentials</h2><table><thead><tr><th>Node</th><th>Potential</th></tr></thead><tbody>' + nodeRows + '</tbody></table>' +
    '<h2>Analysis settings</h2><ul>' + details + '</ul>' +
    '<h2>Method and limitations</h2><p>SPARK uses modified nodal analysis for the supported component models. Diodes use a Shockley equation; BJTs use an isothermal Ebers-Moll model with user-set forward and reverse gains; AC analysis linearises nonlinear devices around their DC bias; transient analysis uses backward Euler. The BJT model omits Early effect, junction capacitances, breakdown, high-level injection and self-heating. The op-amp is a finite open-loop-gain educational model. Verify node connections, source conventions, component models and units independently before relying on the numbers or connecting physical hardware.</p>' +
    '<p class="meta">SPARK · The Engineer’s Desk · Stored and generated locally in your browser.</p></body></html>';
  const url = URL.createObjectURL(new Blob([html],{type:"text/html"}));
  const anchor = document.createElement("a");
  anchor.href = url; anchor.download = "spark-engineering-report.html";
  document.body.append(anchor); anchor.click(); anchor.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1500);
  toast("Report exported. Open the HTML file and choose Print → Save as PDF.");
}
$("exportReport").addEventListener("click", exportReport);

function runAnalysis() {
  $("analysisError").hidden = true;
  const mode = $("analysisMode").value;
  const output = selectedComponent();
  if (!output) { $("analysisError").hidden = false; $("analysisError").textContent = "Add a component before running analysis."; return; }
  try {
    if (mode === "dc") {
      const result = solveDC(circuit);
      rememberAnalysis("DC operating point", result.components, result.nodes, {method:"Modified nodal analysis"});
      const row = result.components.find(item => item.id === output.id);
      setSummary(engineering(row.voltage, "V"), engineering(row.current, "A"), engineering(row.power, "W"));
      renderTable(result.components, "dc");
      renderNodes(result.nodes);
      renderBJTResults(result.transistors);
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
      rememberAnalysis("AC sweep", center.components, center.nodes, {startFrequency:frequencies[0] + " Hz", stopFrequency:frequencies.at(-1) + " Hz", sweepPoints:frequencies.length, reportedPoint:center.frequency + " Hz"});
      const row = center.components.find(item => item.id === output.id);
      setSummary(engineering(row.voltageMagnitude, "V") + " peak", engineering(row.currentMagnitude, "A") + " peak", engineering(row.power, "W"));
      renderTable(center.components, "ac");
      renderNodes(center.nodes, "ac");
      renderBJTResults([]);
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
      rememberAnalysis("Transient simulation", final.components, final.nodes, {duration:result.duration + " s", timeStep:result.dt + " s", samples:result.samples.length, output:output.name});
      const row = final.components.find(item => item.id === output.id);
      setSummary(engineering(row.voltage, "V"), engineering(row.current, "A"), engineering(row.power, "W"));
      renderTable(final.components, "dc");
      renderNodes(final.nodes);
      renderBJTResults([]);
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
setEditorMode("move");
syncModeControls();
updateStatus("Ready. The example circuit is loaded; verify its assumptions and run an analysis.");


// Workspace navigation keeps each engineering task in its own focused view.
for (const button of document.querySelectorAll("[data-studio-page]")) {
  button.addEventListener("click", () => {
    const target = button.dataset.studioPage;
    for (const view of document.querySelectorAll("[data-studio-view]")) {
      view.hidden = view.dataset.studioView !== target;
    }
    for (const item of document.querySelectorAll("[data-studio-page]")) {
      const active = item === button;
      item.classList.toggle("active", active);
      if (active) item.setAttribute("aria-current", "page");
      else item.removeAttribute("aria-current");
    }
    const page = document.querySelector('[data-studio-view="' + target + '"]');
    if (page) {
      const heading = page.querySelector("h1,h2");
      if (heading) document.title = heading.textContent.replace(/\\s+/g, " ").trim() + " · SPARK";
    }
    window.scrollTo({top:0,behavior:"smooth"});
  });
}
