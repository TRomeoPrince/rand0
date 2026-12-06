import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_BJT, evaluateBJT, analyzeBJTCommonEmitterBias,
  generateBJTOutputCharacteristics, parseBJTDescription
} from "../bjt.mjs";
import { solveDC, solveAC, simulateTransient, parseCircuitDescription } from "../engine.mjs";

const near = (actual, expected, tolerance = 1e-6) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, actual + " was not within " + tolerance + " of " + expected);

const dividerCircuit = (options = {}) => ({
  components: [
    { id: "V1", type: "vsource", name: "VCC", n1: "VCC", n2: "0", value: 15, waveform: "dc", dc: 15 },
    { id: "R1", type: "resistor", name: "R1", n1: "VCC", n2: "BASE", value: 39000 },
    { id: "R2", type: "resistor", name: "R2", n1: "BASE", n2: "0", value: 10000 },
    { id: "RC", type: "resistor", name: "RC", n1: "VCC", n2: "COLLECTOR", value: 2200 },
    { id: "RE", type: "resistor", name: "RE", n1: "EMITTER", n2: "0", value: 1000 },
    { id: "Q1", type: "bjt", name: "Q1", n1: "COLLECTOR", base: "BASE", n2: "EMITTER", ...DEFAULT_BJT, ...options }
  ]
});

test("exact Thevenin voltage-divider method reproduces the textbook common-emitter Q-point", () => {
  const result = analyzeBJTCommonEmitterBias({
    VCC: 15, R1: 39000, R2: 10000, RC: 2200, RE: 1000,
    beta: 100, VBE: 0.7, VCEsat: 0.2
  });
  near(result.VTH, 3.061224489795918, 1e-10);
  near(result.RTH, 7959.183673469388, 1e-8);
  near(result.IB, 21.670724854841732e-6, 1e-10);
  near(result.IC, 2.167072485484173e-3, 1e-9);
  near(result.VCE, 8.043697321595806, 1e-8);
  assert.equal(result.region, "forward-active");
});

test("divider-bias worksheet detects saturation and recalculates the load-line point", () => {
  const result = analyzeBJTCommonEmitterBias({
    VCC: 5, R1: 10000, R2: 10000, RC: 1000, RE: 100,
    beta: 100, VBE: 0.7, VCEsat: 0.2
  });
  assert.equal(result.region, "saturation");
  near(result.VCE, 0.2, 1e-10);
  assert.ok(result.IC > 0 && result.IB > 0);
  assert.ok(result.betaForced < 100);
});

test("fixed-bias and emitter-stabilized modes use the exact base-loop resistance", () => {
  const fixed = analyzeBJTCommonEmitterBias({
    biasType: "fixed-bias", VCC: 12, R1: 470000, RC: 2200, RE: 0,
    beta: 100, VBE: 0.7
  });
  near(fixed.IB, (12 - 0.7) / 470000, 1e-12);
  const stabilized = analyzeBJTCommonEmitterBias({
    biasType: "emitter-stabilized", VCC: 12, R1: 470000, RC: 2200, RE: 1000,
    beta: 100, VBE: 0.7
  });
  near(stabilized.IB, (12 - 0.7) / (470000 + 101000), 1e-12);
});

test("Ebers-Moll terminal currents obey KCL and beta in forward active", () => {
  const result = evaluateBJT(DEFAULT_BJT, { collector: 5, base: 0.68, emitter: 0 });
  near(result.currents.reduce((sum, value) => sum + value, 0), 0, 1e-14);
  assert.ok(result.currents[0] > 0);
  assert.ok(result.currents[1] > 0);
  near(result.currents[0] / result.currents[1], 100, 0.01);
  assert.equal(result.region, "forward-active");
});

test("BJT conductance Jacobian agrees with finite differences", () => {
  const model = { ...DEFAULT_BJT, betaF: 120, Is: 2e-14 };
  const voltage = { collector: 4, base: 0.66, emitter: 0.1 };
  const result = evaluateBJT(model, voltage);
  const nodes = ["collector", "base", "emitter"];
  for (let column = 0; column < 3; column++) {
    const perturbed = { ...voltage, [nodes[column]]: voltage[nodes[column]] + 1e-7 };
    const next = evaluateBJT(model, perturbed);
    for (let row = 0; row < 3; row++) {
      const numeric = (next.currents[row] - result.currents[row]) / 1e-7;
      near(numeric, result.jacobian[row][column], Math.max(1e-7, Math.abs(numeric) * 2e-3));
    }
  }
});

test("PNP model mirrors NPN terminal currents and identifies its polarity", () => {
  const npn = evaluateBJT({ ...DEFAULT_BJT, polarity: "NPN" }, { collector: 5, base: 0.68, emitter: 0 });
  const pnp = evaluateBJT({ ...DEFAULT_BJT, polarity: "PNP" }, { collector: -5, base: -0.68, emitter: 0 });
  for (let i = 0; i < 3; i++) near(pnp.currents[i], -npn.currents[i], 1e-12);
  assert.equal(pnp.polarity, "PNP");
});

test("general MNA DC solver calculates a transistor Q-point and region", () => {
  const circuit = dividerCircuit();
  const result = solveDC(circuit);
  const q = result.transistors.find(item => item.id === "Q1");
  assert.ok(q);
  assert.ok(q.IC > 0 && q.IB > 0);
  assert.ok(q.VCE > 5);
  assert.equal(q.region, "forward-active");
  near(q.IC / q.IB, 100, 0.1);
});

test("BJT small-signal AC and transient analyses remain solvable", () => {
  const circuit = dividerCircuit({ Is: 1e-14 });
  circuit.components.push({
    id: "VIN", type: "vsource", name: "VIN", n1: "ACIN", n2: "0",
    value: 0.001, waveform: "sine", frequency: 1000, acAmplitude: 0.001, dc: 0
  });
  circuit.components.push({ id: "RIN", type: "resistor", name: "RIN", n1: "ACIN", n2: "BASE", value: 1000000 });
  const ac = solveAC(circuit, [1000]);
  assert.ok(Number.isFinite(ac[0].components.find(row => row.id === "Q1").currentMagnitude));
  const transient = simulateTransient(circuit, { duration: 0.0002, dt: 0.0001, outputComponent: "RC" });
  assert.equal(transient.samples.length, 3);
});

test("output characteristics provide a family of non-negative collector-current curves", () => {
  const result = generateBJTOutputCharacteristics({
    betaF: 100, baseCurrents: [10e-6, 20e-6, 30e-6], vceMax: 10, points: 20
  });
  assert.equal(result.curves.length, 3);
  assert.equal(result.curves[0].samples.length, 20);
  assert.ok(result.curves[1].samples.at(-1).ic > result.curves[0].samples.at(-1).ic);
  assert.ok(result.curves.every(curve => curve.samples.every(point => point.ic >= 0)));
});

test("natural-language common-emitter question drafts named divider, collector and emitter parts", () => {
  const prompt = "A common-emitter amplifier uses a silicon NPN BJT with beta = 100 and V_BE = 0.7 V. Powered by V_CC = 15 V. Upper bias resistor (R_1): 39 kΩ; Lower bias resistor (R_2): 10 kΩ; Collector resistor (R_C): 2.2 kΩ; Emitter resistor (R_E): 1 kΩ.";
  const parsed = parseBJTDescription(prompt);
  const byId = Object.fromEntries(parsed.circuit.components.map(component => [component.id, component]));
  assert.equal(byId.V1.value, 15);
  assert.equal(byId.R1.value, 39000);
  assert.equal(byId.R2.value, 10000);
  assert.equal(byId.RC.value, 2200);
  assert.equal(byId.RE.value, 1000);
  assert.equal(byId.Q1.betaF, 100);
  assert.equal(byId.Q1.polarity, "NPN");
  assert.equal(parseCircuitDescription(prompt).circuit.components.length, 6);
});

test("BJT model rejects invalid parameters and missing base nodes", () => {
  assert.throws(() => evaluateBJT({ ...DEFAULT_BJT, betaF: 0 }, {}), /invalid beta/i);
  assert.throws(() => solveDC({ components: [
    { id: "Q1", type: "bjt", n1: "C", n2: "E", base: "", betaF: 100 }
  ] }), /base node/i);
});


test("PNP common-emitter network solves with positive Q-point magnitudes", () => {
  const circuit = { components: [
    { id: "V1", type: "vsource", name: "VCC", n1: "VCC", n2: "0", value: 5, waveform: "dc", dc: 5 },
    { id: "R1", type: "resistor", name: "R1", n1: "VCC", n2: "BASE", value: 10000 },
    { id: "R2", type: "resistor", name: "R2", n1: "BASE", n2: "0", value: 30000 },
    { id: "RC", type: "resistor", name: "RC", n1: "COLLECTOR", n2: "0", value: 1000 },
    { id: "RE", type: "resistor", name: "RE", n1: "VCC", n2: "EMITTER", value: 100 },
    { id: "Q1", type: "bjt", name: "Q1", n1: "COLLECTOR", base: "BASE", n2: "EMITTER", ...DEFAULT_BJT, polarity: "PNP" }
  ] };
  const result = solveDC(circuit);
  const q = result.transistors.find(item => item.id === "Q1");
  assert.ok(q.IC > 0 && q.IB > 0 && q.IE > 0);
  assert.ok(q.VCE > 0);
  assert.equal(q.polarity, "PNP");
  assert.equal(q.region, "forward-active");
});
