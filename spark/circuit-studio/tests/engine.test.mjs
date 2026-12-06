import test from "node:test";
import assert from "node:assert/strict";
import { solveDC, solveAC, simulateTransient, parseCircuitDescription, createExampleCircuit, parseEngineeringValue } from "../engine.mjs";

const near = (actual, expected, tolerance = 1e-4) => assert.ok(Math.abs(actual - expected) <= tolerance, actual + " was not within " + tolerance + " of " + expected);

test("DC operating point solves a voltage source and resistor", () => {
  const result = solveDC({ components: [
    { id: "V1", type: "vsource", name: "V1", n1: "VIN", n2: "0", value: 12, waveform: "dc", dc: 12 },
    { id: "R1", type: "resistor", name: "R1", n1: "VIN", n2: "0", value: 1000 }
  ] });
  near(result.nodes.VIN, 12);
  near(result.components.find(c => c.id === "R1").current, 0.012);
  near(result.components.find(c => c.id === "R1").power, 0.144);
});

test("nonlinear diode operating point finds forward voltage and current", () => {
  const result = solveDC({ components: [
    { id: "V1", type: "vsource", name: "V1", n1: "VIN", n2: "0", value: 5, waveform: "dc", dc: 5 },
    { id: "R1", type: "resistor", name: "R1", n1: "VIN", n2: "D", value: 1000 },
    { id: "D1", type: "diode", name: "D1", n1: "D", n2: "0" }
  ] });
  const diode = result.components.find(c => c.id === "D1");
  assert.ok(diode.voltage > 0.5 && diode.voltage < 0.9, "forward drop " + diode.voltage);
  assert.ok(diode.current > 0.003 && diode.current < 0.005, "forward current " + diode.current);
});

test("AC phasor analysis returns resistor voltage and current magnitude", () => {
  const circuit = { components: [
    { id: "V1", type: "vsource", name: "V1", n1: "VIN", n2: "0", value: 2, waveform: "sine", frequency: 1000 },
    { id: "R1", type: "resistor", name: "R1", n1: "VIN", n2: "0", value: 2000 }
  ] };
  const [point] = solveAC(circuit, [1000]);
  near(point.nodes.VIN.magnitude, 2);
  near(point.components.find(c => c.id === "R1").currentMagnitude, 0.001);
});

test("transient RC step response charges toward its source", () => {
  const circuit = { components: [
    { id: "V1", type: "vsource", name: "V1", n1: "VIN", n2: "0", value: 5, waveform: "square", frequency: 1, offset: 0, dc: 0 },
    { id: "R1", type: "resistor", name: "R1", n1: "VIN", n2: "OUT", value: 1000 },
    { id: "C1", type: "capacitor", name: "C1", n1: "OUT", n2: "0", value: 1e-6 }
  ] };
  const result = simulateTransient(circuit, { duration: 0.005, dt: 0.00005, outputComponent: "C1" });
  const last = result.samples.at(-1);
  assert.ok(last.outputVoltage > 4.8, "capacitor voltage " + last.outputVoltage);
  assert.ok(last.outputVoltage < 5.1);
});

test("text description drafts a component chain and discloses assumptions", () => {
  const parsed = parseCircuitDescription("A 12 V AC source at 50 Hz, 10 kilo ohm resistor, 100 mH inductor, 10 uF capacitor, a diode and a 1 k ohm load.");
  const byId = Object.fromEntries(parsed.circuit.components.map(c => [c.id, c]));
  assert.equal(byId.V1.value, 12);
  assert.equal(byId.R1.value, 10000);
  assert.equal(byId.L1.value, 0.1);
  near(byId.C1.value, 10e-6, 1e-15);
  assert.equal(byId.D1.type, "diode");
  assert.equal(byId.RL.value, 1000);
  assert.ok(parsed.warnings.some(w => /series path/i.test(w)));
});

test("example circuit includes all requested component families", () => {
  const types = createExampleCircuit().components.map(c => c.type);
  for (const type of ["vsource", "resistor", "inductor", "capacitor", "diode"]) assert.ok(types.includes(type));
});

test("invalid and singular circuit inputs fail with a useful error", () => {
  assert.throws(() => solveDC({ components: [] }), /at least one/i);
  assert.throws(() => solveDC({ components: [
    { id: "R1", type: "resistor", name: "R1", n1: "A", n2: "A", value: 1000 }
  ] }), /two different connection nodes/i);
});

test("engineering prefixes are interpreted in SI units", () => {
  assert.equal(parseEngineeringValue("10k", "ohm"), 10000);
  near(parseEngineeringValue("100m", "h"), 0.1);
  near(parseEngineeringValue("10u", "f"), 10e-6, 1e-15);
  assert.equal(parseEngineeringValue("10M", "ohm"), 10e6);
});

test("a DC-only source does not become an AC excitation", () => {
  const circuit = { components: [
    { id: "V1", type: "vsource", name: "V1", n1: "VIN", n2: "0", value: 5, waveform: "dc", dc: 5 },
    { id: "R1", type: "resistor", name: "R1", n1: "VIN", n2: "0", value: 1000 }
  ] };
  const [point] = solveAC(circuit, [1000]);
  near(point.nodes.VIN.magnitude, 0, 1e-8);
});


test("finite-gain op-amp voltage follower tracks its non-inverting input", () => {
  const circuit = { components: [
    { id: "V1", type: "vsource", name: "V1", n1: "VIN", n2: "0", value: 5, waveform: "dc", dc: 5 },
    { id: "U1", type: "opamp", name: "U1", n1: "OUT", n2: "0", nonInv: "VIN", inv: "OUT", gain: 100000 },
    { id: "RL", type: "resistor", name: "RL", n1: "OUT", n2: "0", value: 10000 }
  ] };
  const result = solveDC(circuit);
  near(result.nodes.OUT, 5, 0.001);
  const amp = result.components.find(row => row.id === "U1");
  assert.ok(Number.isFinite(amp.current));
  assert.ok(amp.voltage > 4.99);
});

test("op-amp rejects missing input nodes or invalid gain", () => {
  assert.throws(() => solveDC({ components: [
    { id: "U1", type: "opamp", n1: "OUT", n2: "0", nonInv: "IN", inv: "0", gain: 0 }
  ] }), /open-loop gain/i);
});
