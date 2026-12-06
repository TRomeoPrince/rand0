export function layoutCircuit(circuit, options = {}) {
  if (!circuit || !Array.isArray(circuit.components)) {
    throw new TypeError("A circuit with a components array is required.");
  }
  const columns = Math.max(1, Math.floor(options.columns || 4));
  const originX = Number(options.originX ?? 150);
  const originY = Number(options.originY ?? 180);
  const columnGap = Number(options.columnGap ?? 220);
  const rowGap = Number(options.rowGap ?? 150);
  const force = Boolean(options.force);
  return {
    ...circuit,
    components: circuit.components.map((component, index) => {
      const hasPosition = Number.isFinite(Number(component.x)) && Number.isFinite(Number(component.y));
      if (hasPosition && !force) return { ...component, x: Number(component.x), y: Number(component.y) };
      return {
        ...component,
        x: originX + (index % columns) * columnGap,
        y: originY + Math.floor(index / columns) * rowGap
      };
    })
  };
}

function findTerminal(circuit, terminal) {
  if (!terminal || typeof terminal.pin !== "string") throw new RangeError("Choose a valid component terminal.");
  const component = circuit.components.find(item => item.id === terminal.componentId);
  if (!component) throw new RangeError("The selected component no longer exists.");
  const allowed = component.type === "opamp" ? ["n1","n2","nonInv","inv"] : component.type === "bjt" ? ["n1","n2","base"] : ["n1","n2"];
  if (!allowed.includes(terminal.pin)) throw new RangeError("That terminal does not exist on this component.");
  return component;
}

function nextNodeName(components, prefix = "N") {
  const used = new Set(components.flatMap(component => [String(component.n1), String(component.n2), ...(component.type==="opamp"?[String(component.nonInv),String(component.inv)]:component.type==="bjt"?[String(component.base)]:[])]));
  let index = 1;
  while (used.has(prefix + index)) index++;
  return prefix + index;
}

export function connectTerminals(circuit, first, second) {
  if (!circuit || !Array.isArray(circuit.components)) throw new TypeError("A valid circuit is required.");
  if (first?.componentId === second?.componentId && first?.pin === second?.pin) {
    throw new RangeError("Choose two different terminals.");
  }
  const components = circuit.components.map(component => ({ ...component }));
  const draft = { ...circuit, components };
  const a = findTerminal(draft, first);
  const b = findTerminal(draft, second);
  const nodeA = String(a[first.pin] ?? "");
  const nodeB = String(b[second.pin] ?? "");
  if (nodeA && nodeA === nodeB) return { circuit: draft, node: nodeA, changed: false };

  const existing = [nodeA, nodeB].filter(Boolean);
  const node = existing.includes("0") ? "0" : (existing[0] || nextNodeName(components));
  const replaced = new Set(existing.filter(name => name !== node));
  for (const component of components) {
    for (const pin of ["n1", "n2", "nonInv", "inv", "base"]) {
      if (replaced.has(String(component[pin] ?? ""))) component[pin] = node;
    }
  }
  a[first.pin] = node;
  b[second.pin] = node;
  return { circuit: draft, node, changed: true };
}

export function disconnectTerminal(circuit, terminal) {
  if (!circuit || !Array.isArray(circuit.components)) throw new TypeError("A valid circuit is required.");
  const components = circuit.components.map(component => ({ ...component }));
  const draft = { ...circuit, components };
  const component = findTerminal(draft, terminal);
  const previousNode = String(component[terminal.pin] ?? "");
  const node = nextNodeName(components, "OPEN");
  component[terminal.pin] = node;
  return { circuit: draft, node, previousNode, changed: true };
}
