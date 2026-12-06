import { parseCircuitDescription } from "./engine.mjs";

const finite = (value, label) => {
  if (!(Number.isFinite(value) && value > 0)) throw new RangeError("A positive " + label + " is required.");
  return value;
};
const fmt = (value, digits = 5) => Number(value).toPrecision(digits);
const combine = (values, topology, kind) => {
  if (!values.length) return null;
  if (topology === "parallel") {
    if (kind === "C") return values.reduce((a,b)=>a+b,0);
    return 1 / values.reduce((sum,value)=>sum+1/value,0);
  }
  if (kind === "C") return 1 / values.reduce((sum,value)=>sum+1/value,0);
  return values.reduce((a,b)=>a+b,0);
};

/**
 * Offline, deterministic RLC tutor. It explains a limited ideal series/parallel
 * RLC model; it is not a generative AI assistant or a general circuit parser.
 */
export function analyzeRLCDescription(description) {
  const parsed = parseCircuitDescription(description);
  const parts = parsed.circuit.components;
  const topology = parsed.assumptions.topology;
  const R = combine(parts.filter(c=>c.type==="resistor").map(c=>Number(c.value)),topology,"R");
  const L = combine(parts.filter(c=>c.type==="inductor").map(c=>Number(c.value)),topology,"L");
  const C = combine(parts.filter(c=>c.type==="capacitor").map(c=>Number(c.value)),topology,"C");
  finite(R,"resistance"); finite(L,"inductance"); finite(C,"capacitance");
  const source = parts.find(c=>c.type==="vsource");
  const voltagePeak = finite(Number(source?.value), "source-voltage magnitude");
  const frequency = Number(source?.frequency || 50);
  finite(frequency,"analysis frequency");
  const omega = 2*Math.PI*frequency;
  const XL = omega*L;
  const XC = 1/(omega*C);
  const f0 = 1/(2*Math.PI*Math.sqrt(L*C));
  let impedance, phaseRad, currentPeak, qFactor, bandwidth, realPower;

  if (topology === "parallel") {
    const G = 1/R;
    const B = omega*C - 1/(omega*L);
    const Y = Math.hypot(G,B);
    impedance = 1/Y;
    phaseRad = -Math.atan2(B,G);
    currentPeak = voltagePeak*Y;
    qFactor = R/(omega*Math.sqrt(L/C));
    bandwidth = 1/(2*Math.PI*R*C);
    realPower = (voltagePeak/Math.SQRT2)**2*G;
  } else {
    const X = XL-XC;
    impedance = Math.hypot(R,X);
    phaseRad = Math.atan2(X,R);
    currentPeak = voltagePeak/impedance;
    qFactor = omega*Math.sqrt(L/C)/R;
    bandwidth = R/(2*Math.PI*L);
    realPower = (currentPeak/Math.SQRT2)**2*R;
  }
  const currentRms = currentPeak/Math.SQRT2;
  const phaseDeg = phaseRad*180/Math.PI;
  const powerFactor = Math.cos(phaseRad);
  const steps = [
    {title:"Equivalent resistance",formula:topology==="parallel"?"1/R_eq = Σ(1/R_i)":"R_eq = ΣR_i",working:fmt(R)+" Ω"},
    {title:"Inductive reactance",formula:"X_L = 2πfL",working:"2π × "+fmt(frequency)+" × "+fmt(L)+" = "+fmt(XL)+" Ω"},
    {title:"Capacitive reactance",formula:"X_C = 1/(2πfC)",working:"1/(2π × "+fmt(frequency)+" × "+fmt(C)+") = "+fmt(XC)+" Ω"},
    {title:"Resonant frequency",formula:"f₀ = 1/(2π√(LC))",working:"1/(2π√("+fmt(L)+" × "+fmt(C)+")) = "+fmt(f0)+" Hz"},
    {title:"Impedance magnitude",formula:topology==="parallel"?"|Z| = 1/√(G² + B²)":"|Z| = √(R² + (X_L − X_C)²)",working:fmt(impedance)+" Ω"},
    {title:"Circuit current",formula:"I_peak = V_peak / |Z|",working:fmt(voltagePeak)+" / "+fmt(impedance)+" = "+fmt(currentPeak)+" A peak"},
    {title:"Phase angle",formula:"φ = ∠Z",working:fmt(phaseDeg)+"° · "+(phaseDeg>0?"inductive":phaseDeg<0?"capacitive":"at unity phase")},
    {title:"Power factor",formula:"PF = cos(φ)",working:fmt(powerFactor)}
  ];
  const warnings = [...parsed.warnings,
    "Ideal lumped RLC model only. Wiring is inferred as "+topology+"; verify the real schematic before using the result.",
    "The supplied source magnitude is treated as peak voltage for this AC worksheet. RMS current is also shown.",
    "The offline tutor uses fixed analytical RLC equations; it does not replace the full Circuit Studio solver."
  ];
  return {
    topology, values:{R,L,C,frequency,voltagePeak,voltageRms:voltagePeak/Math.SQRT2},
    results:{XL,XC,f0,impedance,currentPeak,currentRms,phaseDeg,powerFactor,qFactor,bandwidth,realPower},
    steps,warnings
  };
}
