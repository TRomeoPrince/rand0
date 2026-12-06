import test from "node:test";
import assert from "node:assert/strict";
import { analyzeRLCDescription } from "../tutor.mjs";

test("series RLC tutor calculates resonance and impedance with explicit working",()=>{
  const result=analyzeRLCDescription("A series RLC circuit has a 10 kΩ resistor, 100 mH inductor, 10 µF capacitor and a 12 V AC source at 50 Hz.");
  assert.equal(result.topology,"series");
  assert.equal(result.values.R,10000);
  assert.equal(result.values.L,0.1);
  assert.ok(Math.abs(result.values.C-10e-6)<1e-15);
  assert.ok(result.results.f0>150 && result.results.f0<160);
  assert.ok(result.results.impedance>10000);
  assert.equal(result.steps.length,8);
  assert.ok(result.warnings.some(w=>/peak voltage/i.test(w)));
});

test("parallel RLC tutor uses parallel equivalent values",()=>{
  const result=analyzeRLCDescription("A parallel RLC circuit has a 1 kΩ resistor, 100 mH inductor, 10 µF capacitor and a 5 V AC source at 100 Hz.");
  assert.equal(result.topology,"parallel");
  assert.equal(result.values.R,1000);
  assert.ok(result.results.impedance>0);
});

test("tutor refuses descriptions without an RLC network",()=>{
  assert.throws(()=>analyzeRLCDescription("A 12 V source and 1 kΩ resistor."),/inductance/i);
});
