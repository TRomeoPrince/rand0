import test from "node:test";
import assert from "node:assert/strict";
import { sampleWave, waveMetrics, solveResistors, parseIPv4, formatIPv4, subnetInfo, logicGate, halfAdder, gateTruthTable } from "../assets/core.mjs";

const close = (actual, expected, tolerance = 1e-9) => assert.ok(Math.abs(actual - expected) < tolerance, actual + " != " + expected);

test("sine wave and metrics are physically consistent", () => {
  close(sampleWave("sine", Math.PI / 2), 1);
  close(sampleWave("sine", Math.PI), 0);
  close(waveMetrics("sine", 50, 2).rms, Math.SQRT2);
  close(waveMetrics("triangle", 25, 3).rms, Math.sqrt(3));
  close(waveMetrics("square", 20, 5).rms, 5);
  close(waveMetrics("sine", 25, 2).periodMs, 40);
  assert.throws(() => waveMetrics("sine", 0, 1), RangeError);
});

test("waveform limits and phases", () => {
  for (const type of ["sine", "square", "triangle", "sawtooth"]) {
    for (let i = -100; i < 100; i++) assert.ok(Math.abs(sampleWave(type, i / 10)) <= 1.00000001);
  }
  close(sampleWave("triangle", 0), -1);
  close(sampleWave("triangle", Math.PI), 1);
  assert.throws(() => sampleWave("invalid", 0), RangeError);
});

test("series circuit: equivalent, current, power and component voltage", () => {
  const c = solveResistors([100, 200, 300], 12, "series");
  close(c.equivalent, 600);
  close(c.totalCurrent, 0.02);
  close(c.totalPower, 0.24);
  close(c.branches.reduce((s, x) => s + x.voltage, 0), 12);
  close(c.branches[0].voltage, 2);
  close(c.branches[2].power, 0.12);
});

test("parallel circuit: branch current conservation", () => {
  const c = solveResistors([100, 200, 400], 10, "parallel");
  close(c.equivalent, 400 / 7);
  close(c.totalCurrent, 0.175);
  close(c.branches.reduce((s, x) => s + x.current, 0), c.totalCurrent);
  for (const branch of c.branches) close(branch.voltage, 10);
});

test("circuit input validation", () => {
  for (const r of [[0, 20], [-1, 100], [Infinity, 20], []])
    assert.throws(() => solveResistors(r, 12, "series"), RangeError);
  assert.throws(() => solveResistors([100], 12, "unknown"), RangeError);
});

test("IPv4 parsing, formatting and invalid values", () => {
  for (const ip of ["0.0.0.0", "10.0.0.1", "192.168.1.10", "255.255.255.255"]) {
    assert.equal(formatIPv4(parseIPv4(ip)), ip);
  }
  for (const ip of ["256.0.0.1", "01.2.3.4", "1.2.3", "1.2.3.4.5", "-1.2.3.4", "abc", ""]) {
    assert.throws(() => parseIPv4(ip), RangeError);
  }
});

test("/24 network, wildcard and host range", () => {
  assert.deepEqual(
    (({ network, broadcast, first, last, mask, wildcard, hosts }) => ({ network, broadcast, first, last, mask, wildcard, hosts }))(subnetInfo("192.168.14.67", 24)),
    { network: "192.168.14.0", broadcast: "192.168.14.255", first: "192.168.14.1",
      last: "192.168.14.254", mask: "255.255.255.0", wildcard: "0.0.0.255", hosts: 254 }
  );
});

test("edge subnets: /0, /31 and /32, private ranges", () => {
  assert.equal(subnetInfo("1.2.3.4", 0).hosts, 4294967294);
  assert.equal(subnetInfo("10.0.0.0", 31).hosts, 2);
  assert.equal(subnetInfo("10.0.0.0", 31).last, "10.0.0.1");
  assert.equal(subnetInfo("8.8.8.8", 32).first, "8.8.8.8");
  assert.equal(subnetInfo("8.8.8.8", 32).hosts, 1);
  assert.equal(subnetInfo("172.20.1.1", 16).privateRange, true);
  assert.equal(subnetInfo("172.32.1.1", 16).privateRange, false);
  assert.throws(() => subnetInfo("1.2.3.4", 33), RangeError);
});

test("logic gates have the correct truth tables", () => {
  assert.deepEqual(gateTruthTable("XOR").map(x => x.output), [0, 1, 1, 0]);
  assert.deepEqual(gateTruthTable("AND").map(x => x.output), [0, 0, 0, 1]);
  assert.deepEqual(gateTruthTable("NAND").map(x => x.output), [1, 1, 1, 0]);
  assert.deepEqual(gateTruthTable("XNOR").map(x => x.output), [1, 0, 0, 1]);
  assert.deepEqual(halfAdder(1, 1), { sum: 0, carry: 1 });
  assert.throws(() => logicGate("XOR", 2, 0), RangeError);
});
