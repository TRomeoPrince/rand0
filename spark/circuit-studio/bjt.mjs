/**
 * SPARK BJT models and textbook bias-analysis helpers.
 * The circuit solver uses an isothermal Ebers-Moll junction model.
 * The hand-calculation helper uses the stated constant-VBE / fixed-beta model.
 */
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
export const DEFAULT_BJT = Object.freeze({
  polarity: "NPN",
  betaF: 100,
  betaR: 1,
  Is: 1e-14,
  Vt: 0.02585,
  gmin: 1e-12
});

function parameters(component = {}) {
  const polarity = String(component.polarity || "NPN").toUpperCase() === "PNP" ? "PNP" : "NPN";
  const betaF = Number(component.betaF ?? component.beta ?? DEFAULT_BJT.betaF);
  const betaR = Number(component.betaR ?? DEFAULT_BJT.betaR);
  const Is = Number(component.Is ?? DEFAULT_BJT.Is);
  const Vt = Number(component.Vt ?? DEFAULT_BJT.Vt);
  const gmin = Number(component.gmin ?? DEFAULT_BJT.gmin);
  if (!(betaF > 0 && betaR > 0 && Is > 0 && Vt > 0 && gmin >= 0) ||
      ![betaF, betaR, Is, Vt, gmin].every(Number.isFinite)) {
    throw new RangeError((component.name || component.id || "BJT") + " has invalid beta, saturation-current or thermal-voltage parameters.");
  }
  return { polarity, sign: polarity === "PNP" ? -1 : 1, betaF, betaR, Is, Vt, gmin };
}

export function classifyBJTRegion(vBE, vBC, threshold = 0.55) {
  if (vBE < threshold && vBC < threshold) return "cutoff";
  if (vBE >= threshold && vBC < threshold) return "forward-active";
  if (vBE >= threshold && vBC >= threshold) return "saturation";
  return "reverse-active";
}

/**
 * Terminal currents are positive into the transistor at C, B and E.
 * Jacobian rows and columns use the same [collector, base, emitter] order.
 * Voltages supplied here are physical node potentials in volts.
 */
export function evaluateBJT(component, voltage = {}) {
  const p = parameters(component);
  const vc = Number(voltage.collector ?? 0);
  const vb = Number(voltage.base ?? 0);
  const ve = Number(voltage.emitter ?? 0);
  const vBE = p.sign * (vb - ve);
  const vBC = p.sign * (vb - vc);
  const alphaF = p.betaF / (p.betaF + 1);
  const alphaR = p.betaR / (p.betaR + 1);
  const expBE = Math.exp(clamp(vBE / p.Vt, -30, 30));
  const expBC = Math.exp(clamp(vBC / p.Vt, -30, 30));
  const iForward = p.Is / alphaF * (expBE - 1) + p.gmin * vBE;
  const iReverse = p.Is / alphaR * (expBC - 1) + p.gmin * vBC;
  const gForward = p.Is / (alphaF * p.Vt) * expBE + p.gmin;
  const gReverse = p.Is / (alphaR * p.Vt) * expBC + p.gmin;

  const collector = p.sign * (alphaF * iForward - iReverse);
  const emitter = p.sign * (-iForward + alphaR * iReverse);
  const base = -(collector + emitter);
  const currents = [collector, base, emitter];

  const jacobian = [
    [gReverse, alphaF * gForward - gReverse, -alphaF * gForward],
    [-(1 - alphaR) * gReverse, (1 - alphaF) * gForward + (1 - alphaR) * gReverse, -(1 - alphaF) * gForward],
    [-alphaR * gReverse, -gForward + alphaR * gReverse, gForward]
  ];
  return {
    currents,
    jacobian,
    vBE,
    vBC,
    vCE: p.sign * (vc - ve),
    betaForced: Math.abs(base) > 1e-30 ? Math.abs(collector / base) : Infinity,
    region: classifyBJTRegion(vBE, vBC),
    polarity: p.polarity
  };
}

function finitePositive(value, label, allowZero = false) {
  const number = Number(value);
  if (!Number.isFinite(number) || (allowZero ? number < 0 : number <= 0)) {
    throw new RangeError(label + (allowZero ? " must be zero or positive." : " must be positive."));
  }
  return number;
}

/**
 * Exact Thevenin-reduced DC bias calculation for a common-emitter stage.
 * R1 is the upper divider resistor and R2 the lower divider resistor.
 * For PNP, the same divider is referenced to VCC and ground and the
 * emitter/collector polarities are mirrored.
 */
export function analyzeBJTCommonEmitterBias(options = {}) {
  const VCC = finitePositive(options.VCC ?? 15, "VCC");
  const RC = finitePositive(options.RC ?? 2200, "RC");
  const RE = finitePositive(options.RE ?? 0, "RE", true);
  const beta = finitePositive(options.beta ?? 100, "beta");
  const VBE = finitePositive(options.VBE ?? 0.7, "VBE");
  const VCEsat = finitePositive(options.VCEsat ?? 0.2, "VCE(sat)");
  const polarity = String(options.polarity || "NPN").toUpperCase() === "PNP" ? "PNP" : "NPN";
  const biasType = options.biasType || "voltage-divider";

  let VTH, RTH, R1, R2 = null;
  if (biasType === "voltage-divider") {
    R1 = finitePositive(options.R1 ?? 39000, "R1");
    R2 = finitePositive(options.R2 ?? 10000, "R2");
    VTH = VCC * R2 / (R1 + R2);
    RTH = R1 * R2 / (R1 + R2);
  } else if (biasType === "fixed-bias" || biasType === "emitter-stabilized") {
    R1 = finitePositive(options.R1 ?? 100000, "RB");
    VTH = polarity === "NPN" ? VCC : 0;
    RTH = R1;
  } else {
    throw new RangeError("Choose voltage-divider, fixed-bias or emitter-stabilized bias.");
  }

  const drive = polarity === "NPN" ? VTH - VBE : VCC - VBE - VTH;
  const denominator = RTH + (beta + 1) * RE;
  let IB = drive / denominator;
  const steps = [
    { title: "Thevenin equivalent", formula: biasType === "voltage-divider" ? "VTH = VCC · R2/(R1 + R2),   RTH = R1 || R2" : "VTH = " + (polarity === "NPN" ? "VCC" : "0") + ",   RTH = RB", working: "VTH = " + VTH.toPrecision(7) + " V; RTH = " + RTH.toPrecision(7) + " Ω." },
    { title: "Base current (forward-active trial)", formula: polarity === "NPN" ? "IB = (VTH − VBE) / [RTH + (β + 1)RE]" : "IB = (VCC − VBE − VTH) / [RTH + (β + 1)RE]", working: "IB = " + (IB * 1e6).toFixed(4) + " µA." }
  ];

  if (!(IB > 0)) {
    IB = 0;
    const VCE = VCC;
    const result = {
      polarity, biasType, region: "cutoff", VCC, R1, R2, RC, RE, beta, VBE, VCEsat,
      VTH, RTH, IB, IC: 0, IE: 0, VB: polarity === "NPN" ? VTH : VTH,
      VE: polarity === "NPN" ? 0 : VCC, VC: polarity === "NPN" ? VCC : 0,
      VCE, VEC: VCE, betaForced: 0, steps,
      assumptions: ["Constant VBE model", "Fixed forward current gain beta", "No leakage current in cutoff"]
    };
    steps.push({ title: "Operating region", formula: "IB ≤ 0 ⇒ cutoff", working: "The bias network does not forward-bias the base-emitter junction." });
    return result;
  }

  const activeIC = beta * IB;
  const activeIE = (beta + 1) * IB;
  let VB, VE, VC, VCE, IC, IE, region = "forward-active";

  if (polarity === "NPN") {
    VE = activeIE * RE;
    VB = VE + VBE;
    VC = VCC - activeIC * RC;
    VCE = VC - VE;
  } else {
    VE = VCC - activeIE * RE;
    VB = VE - VBE;
    VC = activeIC * RC;
    VCE = VE - VC;
  }

  const collectorBaseForward = polarity === "NPN" ? VB >= VC : VC >= VB;
  if (VCE <= VCEsat || collectorBaseForward) {
    region = "saturation";
    if (polarity === "NPN") {
      VE = RE > 0
        ? ((VCC - VCEsat) / RC + (VTH - VBE) / RTH) / (1 / RE + 1 / RC + 1 / RTH)
        : 0;
      VB = VE + VBE;
      VC = VE + VCEsat;
      IB = (VTH - VB) / RTH;
      IC = (VCC - VC) / RC;
      IE = RE > 0 ? VE / RE : IC + IB;
      VCE = VC - VE;
    } else {
      VE = RE > 0
        ? (VCC / RE + VCEsat / RC + (VBE + VTH) / RTH) / (1 / RE + 1 / RC + 1 / RTH)
        : VCC;
      VB = VE - VBE;
      VC = VE - VCEsat;
      IB = (VB - VTH) / RTH;
      IC = VC / RC;
      IE = RE > 0 ? (VCC - VE) / RE : IC + IB;
      VCE = VE - VC;
    }
    if (!(IB > 0 && IC > 0 && IE > 0)) {
      region = "cutoff";
      IB = 0; IC = 0; IE = 0;
      VCE = VCC;
    }
    steps.push({ title: "Saturation correction", formula: "Set VCE ≈ VCE(sat), then apply KCL at base and emitter", working: "The forward-active trial exceeds the available collector load-line current. The saturated operating point is recalculated with VCE(sat) = " + VCEsat + " V." });
  } else {
    IC = activeIC;
    IE = activeIE;
    steps.push({ title: "Collector and emitter currents", formula: "IC = βIB,   IE = (β + 1)IB", working: "IC = " + (IC * 1e3).toFixed(5) + " mA; IE = " + (IE * 1e3).toFixed(5) + " mA." });
  }

  if (region === "cutoff") {
    steps.push({ title: "Operating region", formula: "IB ≤ 0 ⇒ cutoff", working: "The transistor is not conducting under the stated bias conditions." });
  } else {
    steps.push({ title: "Q-point", formula: polarity === "NPN" ? "VCE = VC − VE" : "VEC = VE − VC", working: "VB = " + VB.toFixed(5) + " V; VE = " + VE.toFixed(5) + " V; VC = " + VC.toFixed(5) + " V; " + (polarity === "NPN" ? "VCE" : "VEC") + " = " + VCE.toFixed(5) + " V." });
    steps.push({ title: "Operating region", formula: region === "saturation" ? "VCE ≤ VCE(sat) ⇒ saturation" : "Base-emitter forward biased; base-collector reverse biased ⇒ forward-active", working: region === "saturation" ? "The transistor is saturated; its collector current is limited by the collector load." : "The transistor is in the forward-active region." });
  }

  return {
    polarity, biasType, region, VCC, R1, R2, RC, RE, beta, VBE, VCEsat, VTH, RTH,
    IB, IC, IE, VB, VE, VC, VCE, VEC: VCE,
    betaForced: IB > 0 ? IC / IB : 0,
    steps,
    assumptions: ["Constant VBE model", "Fixed forward current gain beta", "VCE(sat) used only when the active-region trial predicts saturation"]
  };
}

/** Output-characteristic curves from the same Ebers-Moll device equations. */
export function generateBJTOutputCharacteristics(options = {}) {
  const polarity = String(options.polarity || "NPN").toUpperCase() === "PNP" ? "PNP" : "NPN";
  const sign = polarity === "PNP" ? -1 : 1;
  const betaF = Number(options.betaF ?? DEFAULT_BJT.betaF);
  const betaR = Number(options.betaR ?? DEFAULT_BJT.betaR);
  const Is = Number(options.Is ?? DEFAULT_BJT.Is);
  const Vt = Number(options.Vt ?? DEFAULT_BJT.Vt);
  const gmin = Number(options.gmin ?? DEFAULT_BJT.gmin);
  const baseCurrents = options.baseCurrents || [0, 10e-6, 20e-6, 30e-6, 40e-6, 50e-6];
  const points = Math.max(10, Math.min(160, Math.round(options.points ?? 60)));
  const vceMax = finitePositive(options.vceMax ?? 15, "Maximum VCE");
  const model = { id: "Q1", polarity, betaF, betaR, Is, Vt, gmin };
  const curves = baseCurrents.map(target => {
    const ib = finitePositive(Math.abs(Number(target)), "Base current", true);
    const samples = [];
    for (let index = 0; index < points; index++) {
      const vce = vceMax * index / (points - 1);
      if (ib === 0) {
        const result = evaluateBJT(model, { collector: sign * vce, base: sign * -0.5, emitter: 0 });
        samples.push({ vce, ic: Math.max(0, sign * result.currents[0]) });
        continue;
      }
      let low = -0.5, high = 1.0;
      for (let iteration = 0; iteration < 70; iteration++) {
        const mid = (low + high) / 2;
        const result = evaluateBJT(model, { collector: sign * vce, base: sign * mid, emitter: 0 });
        const baseCurrent = sign * result.currents[1];
        if (baseCurrent < ib) low = mid; else high = mid;
      }
      const vbe = (low + high) / 2;
      const result = evaluateBJT(model, { collector: sign * vce, base: sign * vbe, emitter: 0 });
      samples.push({ vce, ic: Math.max(0, sign * result.currents[0]) });
    }
    return { baseCurrent: ib, samples };
  });
  return { polarity, curves, vceMax, points };
}

function prefixedValue(match) {
  if (!match) return null;
  const number = Number(match[1]);
  const prefix = (match[2] || "").replace("µ", "u");
  const factor = { "": 1, k: 1e3, M: 1e6, m: 1e-3, u: 1e-6, n: 1e-9 }[prefix] ?? 1;
  return number * factor;
}

/** Recognises a common-emitter BJT voltage-divider exercise and drafts its netlist. */
export function parseBJTDescription(description) {
  if (typeof description !== "string" || !/\b(?:BJT|transistor|NPN|PNP|common[-\s]?emitter)\b/i.test(description)) return null;
  const source = description.replace(/kilo\s*ohms?/gi, "kΩ").replace(/mega\s*ohms?/gi, "MΩ");
  const read = (pattern, unitPattern = "(?:k|M|m|u|µ|n)?") => {
    const match = source.match(new RegExp(pattern + "\\s*(?:\\([^)]*\\))?\\s*[:=]\\s*([0-9]+(?:\\.[0-9]+)?)\\s*(" + unitPattern + ")", "i"));
    return match ? prefixedValue(match) : null;
  };
  const VCC = read("(?:V[_\\s-]*CC|supply\\s+voltage)", "(?:k|m)?");
  const R1 = read("(?:R[_\\s-]*1|upper\\s+bias\\s+resistor)");
  const R2 = read("(?:R[_\\s-]*2|lower\\s+bias\\s+resistor)");
  const RC = read("(?:R[_\\s-]*C|collector\\s+resistor)");
  const RE = read("(?:R[_\\s-]*E|emitter\\s+resistor)");
  const betaMatch = source.match(/(?:β|\\bbeta\\b|current\\s+gain)\\s*(?:=|of)\\s*([0-9]+(?:\\.[0-9]+)?)/i);
  const vbeMatch = source.match(/(?:V[_\\s-]*BE|base[-\\s]*emitter\\s+(?:turn[-\\s]*on\\s+)?voltage)\\s*(?:=|of)\\s*([0-9]+(?:\\.[0-9]+)?)\\s*(m?V|volts?)?/i);
  const polarity = /\bPNP\b/i.test(source) ? "PNP" : "NPN";
  const values = { VCC: VCC ?? 15, R1: R1 ?? 39000, R2: R2 ?? 10000, RC: RC ?? 2200, RE: RE ?? 1000, beta: betaMatch ? Number(betaMatch[1]) : 100, VBE: vbeMatch ? Number(vbeMatch[1]) * (String(vbeMatch[2] || "V").toLowerCase() === "mv" ? 1e-3 : 1) : 0.7 };
  const warnings = [];
  for (const [key, value] of Object.entries({ VCC, R1, R2, RC, RE, beta: betaMatch?.[1], VBE: vbeMatch?.[1] })) {
    if (value === null || value === undefined) warnings.push("No " + key + " value was recognised; the editable demonstration value " + values[key] + " was inserted.");
  }
  warnings.push("A common-emitter voltage-divider topology was inferred. Check transistor polarity and every node before using the circuit.");
  warnings.push("The Q-point worksheet uses the stated constant VBE and fixed-beta approximation. The circuit simulator uses its nonlinear Ebers-Moll BJT model.");
  const circuit = {
    title: "Common-emitter BJT voltage-divider bias",
    description: "Drafted from a natural-language BJT exercise. Verify all connections.",
    components: polarity === "NPN" ? [
      { id: "V1", type: "vsource", name: "VCC", n1: "VCC", n2: "0", value: values.VCC, waveform: "dc", dc: values.VCC },
      { id: "R1", type: "resistor", name: "R1", n1: "VCC", n2: "BASE", value: values.R1 },
      { id: "R2", type: "resistor", name: "R2", n1: "BASE", n2: "0", value: values.R2 },
      { id: "RC", type: "resistor", name: "RC", n1: "VCC", n2: "COLLECTOR", value: values.RC },
      { id: "RE", type: "resistor", name: "RE", n1: "EMITTER", n2: "0", value: values.RE },
      { id: "Q1", type: "bjt", name: "Q1", n1: "COLLECTOR", base: "BASE", n2: "EMITTER", ...DEFAULT_BJT, betaF: values.beta }
    ] : [
      { id: "V1", type: "vsource", name: "VCC", n1: "VCC", n2: "0", value: values.VCC, waveform: "dc", dc: values.VCC },
      { id: "R1", type: "resistor", name: "R1", n1: "VCC", n2: "BASE", value: values.R1 },
      { id: "R2", type: "resistor", name: "R2", n1: "BASE", n2: "0", value: values.R2 },
      { id: "RC", type: "resistor", name: "RC", n1: "COLLECTOR", n2: "0", value: values.RC },
      { id: "RE", type: "resistor", name: "RE", n1: "VCC", n2: "EMITTER", value: values.RE },
      { id: "Q1", type: "bjt", name: "Q1", n1: "COLLECTOR", base: "BASE", n2: "EMITTER", ...DEFAULT_BJT, polarity: "PNP", betaF: values.beta }
    ]
  };
  return { circuit, warnings, assumptions: { topology: "common-emitter voltage-divider", transistor: polarity, ...values } };
}
