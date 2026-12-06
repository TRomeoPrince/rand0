import test from "node:test";
import assert from "node:assert/strict";
import { layoutCircuit, connectTerminals, disconnectTerminal } from "../editor.mjs";

const circuit = () => ({ components: [
  { id: "V1", type: "vsource", n1: "VIN", n2: "0" },
  { id: "R1", type: "resistor", n1: "VIN", n2: "N1" },
  { id: "R2", type: "resistor", n1: "N1", n2: "0" }
] });

test("schematic layout adds stable positions and preserves manually moved parts", () => {
  const original = circuit();
  original.components[1].x = 420;
  original.components[1].y = 260;
  const laidOut = layoutCircuit(original);
  assert.equal(laidOut.components[1].x, 420);
  assert.equal(laidOut.components[1].y, 260);
  assert.equal(laidOut.components[0].x, 150);
  assert.equal(laidOut.components[2].x, 590);
  assert.equal(laidOut.components[2].y, 180);
  const reset = layoutCircuit(laidOut, { force: true });
  assert.equal(reset.components[1].x, 370);
  assert.equal(reset.components[1].y, 180);
});

test("connecting two terminals merges their complete nets", () => {
  const result = connectTerminals(circuit(), { componentId: "R1", pin: "n2" }, { componentId: "R2", pin: "n1" });
  assert.equal(result.changed, false);
  assert.equal(result.node, "N1");
  const joined = connectTerminals(circuit(), { componentId: "R1", pin: "n2" }, { componentId: "V1", pin: "n2" });
  assert.equal(joined.node, "0");
  assert.equal(joined.circuit.components.find(item => item.id === "R1").n2, "0");
  assert.equal(joined.circuit.components.find(item => item.id === "R2").n1, "0");
});

test("disconnecting a terminal creates a unique isolated node", () => {
  const result = disconnectTerminal(circuit(), { componentId: "R1", pin: "n1" });
  const resistor = result.circuit.components.find(item => item.id === "R1");
  const source = result.circuit.components.find(item => item.id === "V1");
  assert.equal(resistor.n1, "OPEN1");
  assert.equal(source.n1, "VIN");
  assert.equal(result.previousNode, "VIN");
});

test("op-amp input terminals can be connected and disconnected visually",()=>{
  const circuitWithOpamp={components:[
    {id:"U1",type:"opamp",n1:"OUT",n2:"0",nonInv:"VIN",inv:"FB"},
    {id:"R1",type:"resistor",n1:"FB",n2:"0"}
  ]};
  const joined=connectTerminals(circuitWithOpamp,{componentId:"U1",pin:"nonInv"},{componentId:"R1",pin:"n1"});
  assert.equal(joined.changed,true);
  assert.equal(joined.circuit.components.find(c=>c.id==="U1").nonInv,"VIN");
  assert.equal(joined.circuit.components.find(c=>c.id==="R1").n1,"VIN");
  const isolated=disconnectTerminal(joined.circuit,{componentId:"U1",pin:"inv"});
  assert.equal(isolated.circuit.components.find(c=>c.id==="U1").inv,"OPEN1");
});


test("BJT base, collector and emitter terminals can be connected and isolated",()=>{
  const circuitWithBJT={components:[
    {id:"Q1",type:"bjt",n1:"COLLECTOR",base:"BASE",n2:"EMITTER"},
    {id:"R1",type:"resistor",n1:"VIN",n2:"BIAS"}
  ]};
  const joined=connectTerminals(circuitWithBJT,{componentId:"Q1",pin:"base"},{componentId:"R1",pin:"n2"});
  assert.equal(joined.changed,true);
  assert.equal(joined.circuit.components.find(c=>c.id==="Q1").base,"BASE");
  assert.equal(joined.circuit.components.find(c=>c.id==="R1").n2,"BASE");
  const isolated=disconnectTerminal(joined.circuit,{componentId:"Q1",pin:"base"});
  assert.equal(isolated.circuit.components.find(c=>c.id==="Q1").base,"OPEN1");
  assert.equal(isolated.circuit.components.find(c=>c.id==="R1").n2,"BASE");
});
