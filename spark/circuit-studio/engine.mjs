/**
 * SPARK Circuit Studio — dependency-free SPICE-style educational circuit engine.
 * SI units throughout. Two-terminal component current is positive from n1 to n2.
 */
import { DEFAULT_BJT, evaluateBJT, parseBJTDescription } from "./bjt.mjs";
const C = (re = 0, im = 0) => ({ re, im });
const add = (a, b) => C(a.re + b.re, a.im + b.im);
const sub = (a, b) => C(a.re - b.re, a.im - b.im);
const mul = (a, b) => C(a.re * b.re - a.im * b.im, a.re * b.im + a.im * b.re);
const div = (a, b) => {
  const d = b.re * b.re + b.im * b.im;
  if (d < 1e-36) throw new Error("Singular circuit matrix. Check for floating nodes or missing ground connections.");
  return C((a.re * b.re + a.im * b.im) / d, (a.im * b.re - a.re * b.im) / d);
};
const mag = a => Math.hypot(a.re, a.im);
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const ground = node => ["0", "gnd", "ground"].includes(String(node).trim().toLowerCase());
const nodeName = node => ground(node) ? "0" : String(node || "").trim().toUpperCase();

export const COMPONENT_TYPES = ["vsource", "isource", "resistor", "capacitor", "inductor", "diode", "opamp", "bjt"];
export const DEFAULT_DIODE = { Is: 14.11e-9, n: 1.984, Vt: 0.02585, gmin: 1e-12 };

export function parseEngineeringValue(input, expectedUnit = "") {
  const source = String(input).trim().replace(/Ω/g, "ohm").replace(/µ/g, "u");
  const match = source.match(/^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)\s*([kMmunp]?)\s*([a-z]*)$/i);
  if (!match) throw new RangeError("Enter a number with an optional engineering prefix and unit.");
  const value = Number(match[1]);
  const prefix = match[2];
  const unit = match[3].toLowerCase();
  const factors = { "": 1, k: 1e3, M: 1e6, m: 1e-3, u: 1e-6, n: 1e-9, p: 1e-12 };
  if (!Number.isFinite(value)) throw new RangeError("Value must be finite.");
  if (expectedUnit && unit && !unit.startsWith(expectedUnit.toLowerCase())) {
    const aliases = { ohm: ["ohm", "ohms"], h: ["h", "henry", "henries"], f: ["f", "farad", "farads"], v: ["v", "volt", "volts"], hz: ["hz"], a: ["a", "amp", "amps", "ampere", "amperes"] };
    if (!(aliases[expectedUnit.toLowerCase()] || []).includes(unit)) throw new RangeError("Expected a value in " + expectedUnit + ".");
  }
  return value * (prefix === "M" ? 1e6 : (factors[prefix.toLowerCase()] ?? 1));
}

export function createExampleCircuit() {
  return {
    title: "Series RLC with diode and load",
    description: "Illustrative series path. Edit every value and connection to match your actual schematic.",
    components: [
      { id: "V1", type: "vsource", name: "V1", n1: "VIN", n2: "0", value: 12, waveform: "sine", frequency: 50, phase: 0, offset: 0, dc: 0 },
      { id: "R1", type: "resistor", name: "R1", n1: "VIN", n2: "N1", value: 10000 },
      { id: "L1", type: "inductor", name: "L1", n1: "N1", n2: "N2", value: 0.1 },
      { id: "C1", type: "capacitor", name: "C1", n1: "N2", n2: "N3", value: 10e-6 },
      { id: "D1", type: "diode", name: "D1", n1: "N3", n2: "N4", model: "1N4007", ...DEFAULT_DIODE },
      { id: "RL", type: "resistor", name: "RL", n1: "N4", n2: "0", value: 1000 }
    ]
  };
}

function sourceAt(component, time, mode) {
  if (mode === "dc") return Number(component.dc ?? (component.waveform === "dc" ? component.value : 0));
  const amplitude = Number(component.value || 0);
  const frequency = Number(component.frequency || 0);
  const phase = Number(component.phase || 0) * Math.PI / 180;
  const offset = Number(component.offset || 0);
  const angle = 2 * Math.PI * frequency * time + phase;
  const wave = component.waveform || "dc";
  if (wave === "sine") return offset + amplitude * Math.sin(angle);
  if (wave === "square") return offset + amplitude * (Math.sin(angle) >= 0 ? 1 : -1);
  if (wave === "triangle") return offset + amplitude * (2 / Math.PI) * Math.asin(Math.sin(angle));
  return offset + amplitude;
}

function sourceAC(component) {
  const amplitude = Number(component.acAmplitude ?? (component.waveform === "dc" ? 0 : component.value ?? 0));
  const phase = Number(component.phase || 0) * Math.PI / 180;
  return C(amplitude * Math.cos(phase), amplitude * Math.sin(phase));
}

function diodeCurrent(component, voltage) {
  const model = { ...DEFAULT_DIODE, ...component };
  const exponent = clamp(voltage / (model.n * model.Vt), -40, 40);
  return model.Is * (Math.exp(exponent) - 1) + model.gmin * voltage;
}

function diodeSlope(component, voltage) {
  const model = { ...DEFAULT_DIODE, ...component };
  return model.Is / (model.n * model.Vt) * Math.exp(clamp(voltage / (model.n * model.Vt), -40, 40)) + model.gmin;
}

function solveLinear(matrix, rhs) {
  const n = rhs.length;
  const a = matrix.map(row => row.map(v => C(v.re, v.im)));
  const b = rhs.map(v => C(v.re, v.im));
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let row = col + 1; row < n; row++) if (mag(a[row][col]) > mag(a[pivot][col])) pivot = row;
    if (mag(a[pivot][col]) < 1e-18) throw new Error("Circuit is singular. Check that every active node has a path to ground and that the circuit is connected.");
    [a[col], a[pivot]] = [a[pivot], a[col]];
    [b[col], b[pivot]] = [b[pivot], b[col]];
    const divisor = a[col][col];
    for (let j = col; j < n; j++) a[col][j] = div(a[col][j], divisor);
    b[col] = div(b[col], divisor);
    for (let row = 0; row < n; row++) {
      if (row === col) continue;
      const factor = a[row][col];
      if (mag(factor) < 1e-30) continue;
      for (let j = col; j < n; j++) a[row][j] = sub(a[row][j], mul(factor, a[col][j]));
      b[row] = sub(b[row], mul(factor, b[col]));
    }
  }
  return b;
}

function makeTopology(circuit) {
  if (!circuit || !Array.isArray(circuit.components) || !circuit.components.length) throw new RangeError("Add at least one circuit component.");
  const ids = new Set();
  const nodes = new Set();
  for (const component of circuit.components) {
    if (!COMPONENT_TYPES.includes(component.type)) throw new RangeError("Unsupported component type: " + component.type);
    if (!component.id || ids.has(component.id)) throw new RangeError("Every component needs a unique ID.");
    ids.add(component.id);
    component.n1 = nodeName(component.n1);
    component.n2 = nodeName(component.n2);
    if (!component.n1 || !component.n2 || component.n1 === component.n2) throw new RangeError(component.name + " needs two different connection nodes.");
    if (!ground(component.n1)) nodes.add(component.n1);
    if (!ground(component.n2)) nodes.add(component.n2);
    if (component.type === "bjt") {
      component.base = nodeName(component.base);
      component.polarity = String(component.polarity || "NPN").toUpperCase() === "PNP" ? "PNP" : "NPN";
      component.betaF = Number(component.betaF ?? component.beta ?? DEFAULT_BJT.betaF);
      component.betaR = Number(component.betaR ?? DEFAULT_BJT.betaR);
      component.Is = Number(component.Is ?? DEFAULT_BJT.Is);
      component.Vt = Number(component.Vt ?? DEFAULT_BJT.Vt);
      component.gmin = Number(component.gmin ?? DEFAULT_BJT.gmin);
      if (!component.base || !(component.betaF > 0 && component.betaR > 0 && component.Is > 0 && component.Vt > 0 && component.gmin >= 0) ||
          ![component.betaF, component.betaR, component.Is, component.Vt, component.gmin].every(Number.isFinite)) {
        throw new RangeError((component.name || component.id) + " needs a base node and valid BJT model parameters.");
      }
      if (!ground(component.base)) nodes.add(component.base);
    }
    if (component.type === "opamp") {
      component.nonInv = nodeName(component.nonInv);
      component.inv = nodeName(component.inv);
      component.gain = Number(component.gain ?? 100000);
      if (!component.nonInv || !component.inv || !(component.gain > 0 && Number.isFinite(component.gain)))
        throw new RangeError(component.name + " needs valid +/− input nodes and a positive finite open-loop gain.");
      if (!ground(component.nonInv)) nodes.add(component.nonInv);
      if (!ground(component.inv)) nodes.add(component.inv);
    }
    if (["resistor", "capacitor", "inductor"].includes(component.type) && !(Number(component.value) > 0)) throw new RangeError(component.name + " must have a positive component value.");
    if (component.type === "diode" && !(Number(component.Is || DEFAULT_DIODE.Is) > 0 && Number(component.n || DEFAULT_DIODE.n) > 0)) throw new RangeError(component.name + " has an invalid diode model.");
    if (component.type === "vsource" && !Number.isFinite(Number(component.value))) throw new RangeError(component.name + " needs a finite voltage.");
    if (component.type === "isource" && !Number.isFinite(Number(component.value))) throw new RangeError(component.name + " needs a finite current.");
  }
  if (!nodes.size) throw new RangeError("The circuit has no non-ground nodes.");
  const nodeList = [...nodes];
  const nodeIndex = new Map(nodeList.map((node, index) => [node, index]));
  const branchComponents = circuit.components.filter(c => c.type === "vsource" || c.type === "inductor" || c.type === "opamp");
  const branchIndex = new Map(branchComponents.map((component, index) => [component.id, nodeList.length + index]));
  return { nodeList, nodeIndex, branchComponents, branchIndex, size: nodeList.length + branchComponents.length };
}

function buildSystem(circuit, topology, mode, options = {}) {
  const { nodeIndex, branchIndex, size } = topology;
  const matrix = Array.from({ length: size }, () => Array.from({ length: size }, () => C()));
  const rhs = Array.from({ length: size }, () => C());
  const nodeValue = (values, node) => ground(node) ? C() : (values?.[node] || C());
  const stampY = (p, n, y) => {
    const pi = ground(p) ? -1 : nodeIndex.get(p);
    const ni = ground(n) ? -1 : nodeIndex.get(n);
    if (pi >= 0) matrix[pi][pi] = add(matrix[pi][pi], y);
    if (ni >= 0) matrix[ni][ni] = add(matrix[ni][ni], y);
    if (pi >= 0 && ni >= 0) {
      matrix[pi][ni] = sub(matrix[pi][ni], y);
      matrix[ni][pi] = sub(matrix[ni][pi], y);
    }
  };
  const stampI = (p, n, current) => {
    const pi = ground(p) ? -1 : nodeIndex.get(p);
    const ni = ground(n) ? -1 : nodeIndex.get(n);
    if (pi >= 0) rhs[pi] = sub(rhs[pi], current);
    if (ni >= 0) rhs[ni] = add(rhs[ni], current);
  };
  const stampBranch = (component, impedance, voltage) => {
    const k = branchIndex.get(component.id);
    const pi = ground(component.n1) ? -1 : nodeIndex.get(component.n1);
    const ni = ground(component.n2) ? -1 : nodeIndex.get(component.n2);
    if (pi >= 0) { matrix[pi][k] = add(matrix[pi][k], C(1)); matrix[k][pi] = add(matrix[k][pi], C(1)); }
    if (ni >= 0) { matrix[ni][k] = sub(matrix[ni][k], C(1)); matrix[k][ni] = sub(matrix[k][ni], C(1)); }
    matrix[k][k] = sub(matrix[k][k], impedance);
    rhs[k] = add(rhs[k], voltage);
  };
  const stampMultiTerminal = (terminalNodes, currents, jacobian, operatingPoint) => {
    const indices = terminalNodes.map(node => ground(node) ? -1 : nodeIndex.get(node));
    for (let row = 0; row < terminalNodes.length; row++) {
      const rowIndex = indices[row];
      if (rowIndex < 0) continue;
      let equivalent = Number(currents[row] || 0);
      for (let column = 0; column < terminalNodes.length; column++) {
        const conductance = Number(jacobian[row][column] || 0);
        const columnIndex = indices[column];
        equivalent -= conductance * Number(operatingPoint[column] || 0);
        if (columnIndex >= 0) matrix[rowIndex][columnIndex] = add(matrix[rowIndex][columnIndex], C(conductance));
      }
      rhs[rowIndex] = sub(rhs[rowIndex], C(equivalent));
    }
  };

  // SPICE-style gmin shunts keep intentionally floating capacitor nodes numerically defined.
  for (const node of topology.nodeList) matrix[nodeIndex.get(node)][nodeIndex.get(node)] = add(matrix[nodeIndex.get(node)][nodeIndex.get(node)], C(1e-12));

  for (const component of circuit.components) {
    const type = component.type;
    if (type === "resistor") stampY(component.n1, component.n2, C(1 / Number(component.value)));
    else if (type === "capacitor") {
      if (mode === "ac") stampY(component.n1, component.n2, C(0, 2 * Math.PI * options.frequency * Number(component.value)));
      if (mode === "transient") {
        const conductance = Number(component.value) / options.dt;
        const previous = Number(options.previousVoltage?.[component.id] || 0);
        stampY(component.n1, component.n2, C(conductance));
        stampI(component.n1, component.n2, C(-conductance * previous));
      }
    } else if (type === "inductor") {
      if (mode === "dc") stampBranch(component, C(), C());
      else if (mode === "ac") stampBranch(component, C(0, 2 * Math.PI * options.frequency * Number(component.value)), C());
      else {
        const impedance = Number(component.value) / options.dt;
        const previous = Number(options.previousCurrent?.[component.id] || 0);
        stampBranch(component, C(impedance), C(-impedance * previous));
      }
    } else if (type === "vsource") {
      const voltage = mode === "ac" ? sourceAC(component) : C(sourceAt(component, options.time || 0, mode));
      stampBranch(component, C(), voltage);
    } else if (type === "isource") {
      const current = mode === "ac" ? sourceAC(component) : C(sourceAt(component, options.time || 0, mode));
      stampI(component.n1, component.n2, current);
    } else if (type === "opamp") {
      // Finite-gain ideal op-amp: V(out+) - V(out−) = Aol · (V+ - V−).
      // Inputs draw no current; the output branch is an MNA unknown.
      const k = branchIndex.get(component.id);
      const op = ground(component.n1) ? -1 : nodeIndex.get(component.n1);
      const on = ground(component.n2) ? -1 : nodeIndex.get(component.n2);
      const ip = ground(component.nonInv) ? -1 : nodeIndex.get(component.nonInv);
      const im = ground(component.inv) ? -1 : nodeIndex.get(component.inv);
      if (op >= 0) { matrix[op][k] = add(matrix[op][k], C(1)); matrix[k][op] = add(matrix[k][op], C(1)); }
      if (on >= 0) { matrix[on][k] = sub(matrix[on][k], C(1)); matrix[k][on] = sub(matrix[k][on], C(1)); }
      if (ip >= 0) matrix[k][ip] = sub(matrix[k][ip], C(component.gain));
      if (im >= 0) matrix[k][im] = add(matrix[k][im], C(component.gain));
    } else if (type === "diode") {
      const bias = options.diodeBias?.[component.id];
      if (mode === "ac") stampY(component.n1, component.n2, C(diodeSlope(component, bias || 0)));
      else {
        const vp = nodeValue(options.guess, component.n1);
        const vn = nodeValue(options.guess, component.n2);
        const voltage = vp.re - vn.re;
        const conductance = diodeSlope(component, voltage);
        const equivalent = diodeCurrent(component, voltage) - conductance * voltage;
        stampY(component.n1, component.n2, C(conductance));
        stampI(component.n1, component.n2, C(equivalent));
      }
    } else if (type === "bjt") {
      const bias = options.bjtBias?.[component.id];
      const vc = mode === "ac" ? Number(bias?.collector || 0) : nodeValue(options.guess, component.n1).re;
      const vb = mode === "ac" ? Number(bias?.base || 0) : nodeValue(options.guess, component.base).re;
      const ve = mode === "ac" ? Number(bias?.emitter || 0) : nodeValue(options.guess, component.n2).re;
      const model = evaluateBJT(component, { collector: vc, base: vb, emitter: ve });
      const currents = mode === "ac" ? [0, 0, 0] : model.currents;
      stampMultiTerminal([component.n1, component.base, component.n2], currents, model.jacobian, [vc, vb, ve]);
    }
  }
  return { matrix, rhs };
}

function unpackSolution(solution, topology) {
  const nodes = {};
  for (let i = 0; i < topology.nodeList.length; i++) nodes[topology.nodeList[i]] = solution[i];
  const branches = {};
  for (const [id, index] of topology.branchIndex) branches[id] = solution[index];
  return { nodes, branches };
}

function solveLinearMode(circuit, topology, mode, options = {}) {
  const system = buildSystem(circuit, topology, mode, options);
  const solution = solveLinear(system.matrix, system.rhs);
  return unpackSolution(solution, topology);
}

function solveNonlinear(circuit, topology, mode, options = {}) {
  const guess = { ...(options.previousNodes || {}) };
  let solved = null;
  const nonlinear = circuit.components.some(c => c.type === "diode" || c.type === "bjt");
  const limit = nonlinear ? 160 : 1;
  for (let iteration = 0; iteration < limit; iteration++) {
    const system = buildSystem(circuit, topology, mode, { ...options, guess });
    const vector = solveLinear(system.matrix, system.rhs);
    solved = unpackSolution(vector, topology);
    if (!nonlinear) return solved;
    let largest = 0;
    const damping = iteration < 4 ? 0.7 : 0.85;
    for (const node of topology.nodeList) {
      const old = guess[node]?.re || 0;
      const next = solved.nodes[node].re;
      const blended = old + damping * (next - old);
      largest = Math.max(largest, Math.abs(blended - old));
      guess[node] = C(blended);
    }
    if (largest < 1e-8) return solved;
  }
  if (!solved) throw new Error("The nonlinear circuit did not converge.");
  return solved;
}

function componentMeasurements(circuit, solved, mode = "dc", options = {}) {
  return circuit.components.map(component => {
    const vp = ground(component.n1) ? C() : (solved.nodes[component.n1] || C());
    const vn = ground(component.n2) ? C() : (solved.nodes[component.n2] || C());
    const voltage = sub(vp, vn);
    let current = C();
    if (component.type === "resistor") current = div(voltage, C(Number(component.value)));
    else if (component.type === "capacitor") {
      if (mode === "ac") current = mul(C(0, 2 * Math.PI * options.frequency * Number(component.value)), voltage);
      else if (mode === "transient") {
        const previous = Number(options.previousVoltage?.[component.id] || 0);
        current = C(Number(component.value) / options.dt * (voltage.re - previous));
      }
    } else if (component.type === "inductor" || component.type === "vsource" || component.type === "opamp") current = solved.branches[component.id] || C();
    else if (component.type === "isource") current = mode === "ac" ? sourceAC(component) : C(sourceAt(component, options.time || 0, mode));
    else if (component.type === "diode") {
      if (mode === "ac") current = mul(C(diodeSlope(component, options.diodeBias?.[component.id] || 0)), voltage);
      else current = C(diodeCurrent(component, voltage.re));
    } else if (component.type === "bjt") {
      const baseNode = ground(component.base) ? C() : (solved.nodes[component.base] || C());
      const bias = options.bjtBias?.[component.id];
      const model = evaluateBJT(component, mode === "ac"
        ? { collector: bias?.collector || 0, base: bias?.base || 0, emitter: bias?.emitter || 0 }
        : { collector: vp.re, base: baseNode.re, emitter: vn.re });
      let baseCurrent, emitterCurrent;
      if (mode === "ac") {
        const terminalVoltages = [vp, baseNode, vn];
        const smallSignal = model.jacobian.map(row => row.reduce((sum, conductance, index) => add(sum, mul(C(conductance), terminalVoltages[index])), C()));
        current = smallSignal[0];
        baseCurrent = smallSignal[1];
        emitterCurrent = smallSignal[2];
      } else {
        current = C(model.currents[0]);
        baseCurrent = C(model.currents[1]);
        emitterCurrent = C(model.currents[2]);
      }
      const betaSign = component.polarity === "PNP" ? -1 : 1;
      var bjtDetails = {
        baseCurrent, emitterCurrent,
        baseEmitterVoltage: model.vBE * betaSign,
        baseCollectorVoltage: model.vBC * betaSign,
        internalVBE: model.vBE, internalVBC: model.vBC, internalVCE: model.vCE,
        region: model.region, betaForced: model.betaForced,
        polarity: model.polarity
      };
    }
    const power = mode === "ac" ? 0.5 * (voltage.re * current.re + voltage.im * current.im) : voltage.re * current.re;
    return {
      id: component.id, name: component.name || component.id, type: component.type,
      voltage, current, power,
      voltageMagnitude: mag(voltage), currentMagnitude: mag(current),
      ...(component.type === "bjt" ? bjtDetails : {})
    };
  });
}

export function solveDC(circuit) {
  const topology = makeTopology(circuit);
  const solved = solveNonlinear(circuit, topology, "dc", { time: 0 });
  const measurements = componentMeasurements(circuit, solved, "dc");
  const rows = measurements.map(row => ({
    ...row,
    voltage: row.voltage.re,
    current: row.current.re,
    ...(row.type === "bjt" ? {
      baseCurrent: row.baseCurrent.re,
      emitterCurrent: row.emitterCurrent.re
    } : {})
  }));
  return {
    mode: "dc",
    nodes: Object.fromEntries(Object.entries(solved.nodes).map(([key, value]) => [key, value.re])),
    components: rows,
    transistors: rows.filter(row => row.type === "bjt").map(row => ({
      id: row.id, name: row.name, polarity: row.polarity, region: row.region,
      IC: Math.abs(row.current), IB: Math.abs(row.baseCurrent), IE: Math.abs(row.emitterCurrent),
      VCE: row.internalVCE, VBE: row.internalVBE, VBC: row.internalVBC,
      betaForced: row.betaForced
    })),
    totalIterations: circuit.components.some(c => c.type === "diode" || c.type === "bjt") ? "nonlinear" : 1
  };
}

export function solveAC(circuit, frequencies = [50, 100, 200, 500, 1000, 2000, 5000, 10000]) {
  if (!Array.isArray(frequencies) || !frequencies.length || frequencies.some(f => !(Number(f) > 0 && Number.isFinite(Number(f))))) throw new RangeError("AC frequencies must be positive.");
  const topology = makeTopology(circuit);
  const dcSolved = solveNonlinear(circuit, topology, "dc", { time: 0 });
  const diodeBias = {};
  for (const component of circuit.components.filter(c => c.type === "diode")) {
    const vp = ground(component.n1) ? 0 : (dcSolved.nodes[component.n1]?.re || 0);
    const vn = ground(component.n2) ? 0 : (dcSolved.nodes[component.n2]?.re || 0);
    diodeBias[component.id] = vp - vn;
  }
  const bjtBias = {};
  for (const component of circuit.components.filter(c => c.type === "bjt")) {
    bjtBias[component.id] = {
      collector: ground(component.n1) ? 0 : (dcSolved.nodes[component.n1]?.re || 0),
      base: ground(component.base) ? 0 : (dcSolved.nodes[component.base]?.re || 0),
      emitter: ground(component.n2) ? 0 : (dcSolved.nodes[component.n2]?.re || 0)
    };
  }
  return frequencies.map(frequency => {
    const solved = solveLinearMode(circuit, topology, "ac", { frequency: Number(frequency), diodeBias, bjtBias });
    const rows = componentMeasurements(circuit, solved, "ac", { frequency: Number(frequency), diodeBias, bjtBias });
    return {
      frequency: Number(frequency),
      nodes: Object.fromEntries(Object.entries(solved.nodes).map(([key, value]) => [key, { magnitude: mag(value), phase: Math.atan2(value.im, value.re) * 180 / Math.PI }])),
      components: rows.map(row => ({ id: row.id, name: row.name, voltageMagnitude: row.voltageMagnitude, currentMagnitude: row.currentMagnitude, power: row.power }))
    };
  });
}

export function simulateTransient(circuit, options = {}) {
  const duration = Number(options.duration ?? 0.02);
  const dt = Number(options.dt ?? 0.0001);
  if (!(duration > 0 && dt > 0 && Number.isFinite(duration) && Number.isFinite(dt))) throw new RangeError("Simulation duration and time step must be positive.");
  const steps = Math.ceil(duration / dt);
  if (steps > 5000) throw new RangeError("Choose a larger time step or shorter duration (maximum 5,000 steps).");
  const topology = makeTopology(circuit);
  let previous = solveNonlinear(circuit, topology, "dc", { time: 0 });
  let previousVoltage = {};
  let previousCurrent = {};
  for (const component of circuit.components) {
    const vp = ground(component.n1) ? 0 : (previous.nodes[component.n1]?.re || 0);
    const vn = ground(component.n2) ? 0 : (previous.nodes[component.n2]?.re || 0);
    previousVoltage[component.id] = vp - vn;
    previousCurrent[component.id] = previous.branches[component.id]?.re || 0;
  }
  const selected = options.outputComponent || circuit.components.find(c => c.type === "resistor" && /load/i.test(c.name || c.id))?.id || circuit.components.find(c => c.type === "resistor")?.id;
  const output = [];
  for (let step = 0; step <= steps; step++) {
    const time = step * dt;
    const solved = solveNonlinear(circuit, topology, "transient", {
      time, dt, previousNodes: previous.nodes, previousVoltage, previousCurrent
    });
    const measurements = componentMeasurements(circuit, solved, "transient", { time, dt, previousVoltage, previousCurrent });
    const row = measurements.find(item => item.id === selected);
    output.push({
      time,
      nodes: Object.fromEntries(Object.entries(solved.nodes).map(([key, value]) => [key, value.re])),
      outputVoltage: row?.voltage?.re ?? 0,
      outputCurrent: row?.current?.re ?? 0,
      components: measurements.map(item => ({ id: item.id, voltage: item.voltage.re, current: item.current.re, power: item.power }))
    });
    previousVoltage = {};
    previousCurrent = {};
    for (const component of circuit.components) {
      const vp = ground(component.n1) ? 0 : (solved.nodes[component.n1]?.re || 0);
      const vn = ground(component.n2) ? 0 : (solved.nodes[component.n2]?.re || 0);
      previousVoltage[component.id] = vp - vn;
      previousCurrent[component.id] = solved.branches[component.id]?.re || 0;
    }
    previous = solved;
  }
  return { mode: "transient", dt, duration, outputComponent: selected, samples: output };
}

function parsePrefixed(match, unit) {
  if (!match) return null;
  const value = Number(match[1]);
  const prefix = match[2] || "";
  const scale = { "": 1, k: 1e3, M: 1e6, m: 1e-3, u: 1e-6, µ: 1e-6, n: 1e-9 };
  return value * (scale[prefix] ?? 1) * unit;
}

export function parseCircuitDescription(description) {
  if (typeof description !== "string" || !description.trim()) throw new RangeError("Describe the circuit first.");
  const bjtDraft = parseBJTDescription(description);
  if (bjtDraft) return bjtDraft;
  const source = description.replace(/kilo\s*ohms?/gi, "kΩ").replace(/mega\s*ohms?/gi, "MΩ")
    .replace(/milli\s*henries?/gi, "mH").replace(/micro\s*henries?/gi, "uH")
    .replace(/micro\s*farads?/gi, "uF").replace(/nano\s*farads?/gi, "nF")
    .replace(/milli\s*farads?/gi, "mF").replace(/micro\s*amps?/gi, "uA");
  const warnings = [];
  const resistors = [...source.matchAll(/(\d+(?:\.\d+)?)\s*(k|M|m|u|µ|n)?\s*(?:ohms?|Ω)(?![a-z])/gi)]
    .map(m => parsePrefixed(m, 1));
  const inductors = [...source.matchAll(/(\d+(?:\.\d+)?)\s*(mH|uH|µH|H|henries?)(?![a-z])/gi)]
    .map(match => Number(match[1]) * (match[2].toLowerCase().startsWith("mh") ? 1e-3 : match[2].toLowerCase().startsWith("uh") || match[2].startsWith("µ") ? 1e-6 : 1));
  const capacitors = [...source.matchAll(/(\d+(?:\.\d+)?)\s*(uF|µF|nF|mF|F|farads?)(?![a-z])/gi)]
    .map(m => Number(m[1]) * (m[2].toLowerCase().startsWith("uf") || m[2].startsWith("µ") ? 1e-6 : m[2].toLowerCase().startsWith("nf") ? 1e-9 : m[2].toLowerCase().startsWith("mf") ? 1e-3 : 1));
  const voltageMatches = [...source.matchAll(/(\d+(?:\.\d+)?)\s*(kV|mV|V|volts?)(?![a-z])/gi)];
  const frequencyMatch = source.match(/(\d+(?:\.\d+)?)\s*(kHz|Hz)(?![a-z])/i);
  const voltage = voltageMatches.length ? Number(voltageMatches[0][1]) * (voltageMatches[0][2].toLowerCase() === "kv" ? 1000 : voltageMatches[0][2].toLowerCase() === "mv" ? 0.001 : 1) : null;
  const frequency = frequencyMatch ? Number(frequencyMatch[1]) * (frequencyMatch[2].toLowerCase() === "khz" ? 1000 : 1) : null;
  const mentionsR = /\bresistor\b|\bresistance\b|\bRLC\b/i.test(source) || resistors.length > 0;
  const mentionsL = /\binductor\b|\bRLC\b/i.test(source) || inductors.length > 0;
  const mentionsC = /\bcapacitor\b|\bRLC\b/i.test(source) || capacitors.length > 0;
  const mentionsD = /\bdiode\b|\b1N400[0-9]\b/i.test(source);
  const mentionsLoad = /\bload\b/i.test(source);
  const parallel = /\bparallel\b/i.test(source);
  const components = [];
  const push = component => components.push(component);
  const sourceIsAC = /\bAC\b|alternating|sinusoidal/i.test(source) || frequency !== null;
  const sourceValue = voltage ?? 12;
  if (voltage === null) warnings.push("No source voltage was supplied; a 12 V demonstration source was inserted. Replace it with the actual value.");
  if (sourceIsAC && frequency === null) warnings.push("No AC frequency was supplied; 50 Hz was used as a demonstration value.");
  push({ id: "V1", type: "vsource", name: "V1", n1: "VIN", n2: "0", value: sourceValue, waveform: sourceIsAC ? "sine" : "dc", frequency: frequency ?? 50, phase: 0, offset: 0, dc: sourceIsAC ? 0 : sourceValue });

  let rValues = resistors;
  let loadValue = null;
  const loadMatch = source.match(/(\d+(?:\.\d+)?)\s*(k|M|m|u|µ|n)?\s*(?:ohms?|Ω)\s*(?:load|load resistor)\b/i)
    || source.match(/\bload(?: resistor)?[^0-9]{0,24}(\d+(?:\.\d+)?)\s*(k|M|m|u|µ|n)?\s*(?:ohms?|Ω)/i);
  if (loadMatch) {
    loadValue = Number(loadMatch[1]) * ({ "": 1, k: 1e3, M: 1e6, m: 1e-3, u: 1e-6, µ: 1e-6, n: 1e-9 }[loadMatch[2] || ""]);
    const index = rValues.findIndex(v => Math.abs(v - loadValue) < 1e-9);
    if (index >= 0) rValues = rValues.filter((_, i) => i !== index);
  } else if (mentionsLoad && rValues.length > 1) loadValue = rValues.pop();
  if (mentionsR) {
    if (!rValues.length) { rValues = [10000]; warnings.push("No resistor value was supplied; R1 = 10 kΩ is an editable demonstration assumption."); }
    rValues.forEach((value, index) => push({ id: "R" + (index + 1), type: "resistor", name: "R" + (index + 1), n1: "", n2: "", value }));
  }
  if (mentionsL) {
    if (!inductors.length) warnings.push("No inductance was supplied; L1 = 100 mH is an editable demonstration assumption.");
    const values = inductors.length ? inductors : [0.1];
    values.forEach((value, index) => push({ id: "L" + (index + 1), type: "inductor", name: "L" + (index + 1), n1: "", n2: "", value }));
  }
  if (mentionsC) {
    if (!capacitors.length) warnings.push("No capacitance was supplied; C1 = 10 µF is an editable demonstration assumption.");
    const values = capacitors.length ? capacitors : [10e-6];
    values.forEach((value, index) => push({ id: "C" + (index + 1), type: "capacitor", name: "C" + (index + 1), n1: "", n2: "", value }));
  }
  if (mentionsD) push({ id: "D1", type: "diode", name: "D1", model: "1N4007", ...DEFAULT_DIODE, n1: "", n2: "" });
  if (mentionsLoad) {
    if (loadValue === null) { loadValue = 1000; warnings.push("No load resistance was supplied; RL = 1 kΩ is an editable demonstration assumption."); }
    push({ id: "RL", type: "resistor", name: "RL", n1: "", n2: "", value: loadValue });
  }
  if (!mentionsR && !mentionsL && !mentionsC && !mentionsD && !mentionsLoad) {
    push({ id: "R1", type: "resistor", name: "R1", n1: "", n2: "", value: 1000 });
    warnings.push("No recognizable component was found; a 1 kΩ resistor was inserted as a starter.");
  }
  const passive = components.filter(c => c.type !== "vsource");
  if (parallel) {
    passive.forEach(component => { component.n1 = "VIN"; component.n2 = "0"; });
  } else {
    let previous = "VIN";
    passive.forEach((component, index) => {
      const next = index === passive.length - 1 ? "0" : "N" + (index + 1);
      component.n1 = previous;
      component.n2 = next;
      previous = next;
    });
  }
  warnings.push(parallel ? "A parallel connection was inferred from your wording. Confirm that every branch really shares the same two nodes." : "A series path was drafted from the component order in your description. Confirm the actual junctions before trusting results.");
  if (sourceIsAC) warnings.push("AC source values are treated as peak amplitude in the transient and phasor views. Convert RMS values to peak values if needed.");
  return {
    circuit: { title: "Circuit drafted from description", components },
    warnings,
    assumptions: { topology: parallel ? "parallel" : "series", sourceVoltage: sourceValue, sourceType: sourceIsAC ? "AC sine" : "DC" }
  };
}
