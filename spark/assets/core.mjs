/**
 * SPARK's portable, deterministic engineering calculation library.
 * Pure functions so the numbers can be trusted without a browser.
 */
export const WAVEFORMS = ["sine", "square", "triangle", "sawtooth"];
export const GATES = ["AND", "OR", "XOR", "NAND", "NOR", "XNOR"];

export function sampleWave(type, radians) {
  if (!WAVEFORMS.includes(type) || !Number.isFinite(radians)) throw new RangeError("Invalid waveform input");
  const turns = ((radians / (2 * Math.PI)) % 1 + 1) % 1;
  if (type === "sine") return Math.sin(radians);
  if (type === "square") return turns < 0.5 ? 1 : -1;
  if (type === "triangle") return 1 - 4 * Math.abs(turns - 0.5);
  return 2 * turns - 1;
}

export function waveMetrics(type, frequency, amplitude) {
  if (!WAVEFORMS.includes(type)) throw new RangeError("Unknown waveform");
  if (!Number.isFinite(frequency) || frequency <= 0 || !Number.isFinite(amplitude) || amplitude < 0)
    throw new RangeError("Frequency must be positive and amplitude nonnegative");
  const ratio = type === "sine" ? Math.SQRT1_2 : type === "square" ? 1 : 1 / Math.sqrt(3);
  return {
    frequency, amplitude,
    periodMs: 1000 / frequency,
    peakToPeak: 2 * amplitude,
    rms: amplitude * ratio
  };
}

export function solveResistors(resistances, sourceVoltage, topology) {
  if (!Array.isArray(resistances) || resistances.length < 1 || resistances.length > 12 ||
      !resistances.every(r => Number.isFinite(r) && r > 0) ||
      !Number.isFinite(sourceVoltage) || !["series", "parallel"].includes(topology)) {
    throw new RangeError("Enter finite positive resistances, a finite voltage, and a valid topology");
  }
  const equivalent = topology === "series"
    ? resistances.reduce((sum, r) => sum + r, 0)
    : 1 / resistances.reduce((sum, r) => sum + 1 / r, 0);
  const totalCurrent = sourceVoltage / equivalent;
  const branches = resistances.map((resistance, index) => {
    const voltage = topology === "series" ? totalCurrent * resistance : sourceVoltage;
    const current = voltage / resistance;
    return { index: index + 1, resistance, voltage, current, power: current * current * resistance };
  });
  return {
    topology, sourceVoltage, equivalent, totalCurrent,
    totalPower: sourceVoltage * totalCurrent, branches
  };
}

export function parseIPv4(input) {
  if (typeof input !== "string" || !/^(?:0|[1-9]\d{0,2})(?:\.(?:0|[1-9]\d{0,2})){3}$/.test(input))
    throw new RangeError("Enter an IPv4 address such as 192.168.1.10");
  const octets = input.split(".").map(Number);
  if (octets.some(n => n > 255)) throw new RangeError("IPv4 octets must be between 0 and 255");
  return (((octets[0] * 2 ** 24) + (octets[1] << 16) + (octets[2] << 8) + octets[3]) >>> 0);
}

export function formatIPv4(value) {
  const n = value >>> 0;
  return [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join(".");
}

export function subnetInfo(address, cidr) {
  const ip = parseIPv4(address);
  const prefix = Number(cidr);
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > 32 || String(cidr).trim() === "")
    throw new RangeError("CIDR must be a whole number between 0 and 32");
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  const network = (ip & mask) >>> 0;
  const broadcast = (network | (~mask >>> 0)) >>> 0;
  const first = prefix >= 31 ? network : network + 1;
  const last = prefix >= 31 ? broadcast : broadcast - 1;
  const count = prefix === 32 ? 1 : prefix === 31 ? 2 : 2 ** (32 - prefix) - 2;
  const a = ip >>> 24;
  const b = (ip >>> 16) & 255;
  const privateRange = a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
  return {
    ip: formatIPv4(ip), cidr: prefix, network: formatIPv4(network),
    broadcast: formatIPv4(broadcast), mask: formatIPv4(mask),
    wildcard: formatIPv4(~mask >>> 0), first: formatIPv4(first),
    last: formatIPv4(last), hosts: count, privateRange,
    binary: ip.toString(2).padStart(32, "0").match(/.{8}/g).join("."),
    pointToPoint: prefix === 31, hostRoute: prefix === 32
  };
}

export function logicGate(name, a, b) {
  if (!GATES.includes(name) || ![a, b].every(x => x === 0 || x === 1))
    throw new RangeError("Gate must be valid and inputs must be binary");
  const and = a & b, or = a | b, xor = a ^ b;
  return { AND: and, OR: or, XOR: xor, NAND: 1 - and, NOR: 1 - or, XNOR: 1 - xor }[name];
}

export function halfAdder(a, b) {
  return { sum: logicGate("XOR", a, b), carry: logicGate("AND", a, b) };
}

export function gateTruthTable(name) {
  return [[0, 0], [0, 1], [1, 0], [1, 1]].map(([a, b]) => ({ a, b, output: logicGate(name, a, b) }));
}
