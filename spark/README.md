# ✳ SPARK — The Engineer's Desk

> A hands-on engineering workspace for circuits, signals, networks and digital logic.

SPARK is an offline-capable **Computer & Communications Engineering (CCE)** workbench. It runs in a modern browser without accounts, telemetry, API keys, npm packages, frameworks or a build step.

## Product structure

SPARK is organised as a set of focused workspaces rather than one long engineering page. The main Engineer's Desk is the entry point and navigation hub. Each substantial tool opens in its own workspace, with its own controls, working area and results.

- **Engineer's Desk** — overview and navigation to the individual labs.
- **Circuit Studio** — Overview, Transistor Lab, Circuit Builder and Analysis workspaces, each reached from a persistent responsive navigation rail.
- **HOP Network Lab** — a separate topology and packet-simulation workspace.
- **Field Notebook** — a separate view for experiment notes and local backups.

The workflow is deliberately progressive: describe or choose a problem, construct or verify its model, run the appropriate analysis, then inspect and export the results. Advanced controls stay in their relevant workspace instead of competing for attention on the opening screen.

## What's inside

| Lab | What it does |
| --- | --- |
| **Signal Studio** | Waveform generator and oscilloscope with frequency, amplitude, phase, period, RMS and peak-to-peak measurements |
| **Circuit Bench** | DC series/parallel resistor networks with per-branch voltage, current and power |
| **Circuit Studio** | Text-to-circuit drafts, draggable schematic editor, terminal wiring/disconnection, DC operating point, nonlinear diode and NPN/PNP BJT models, AC sweep and transient simulation |
| **Engineering Tutor** | Offline, step-by-step ideal RLC worksheet for series and parallel networks |
| **Network Toolkit** | IPv4/CIDR calculator with network, broadcast, mask, wildcard, usable range and binary display |
| **HOP Network Lab** | Editable topology, IPv4 configuration, simulated ARP/DHCP exchanges, multi-router forwarding and ping diagnostics |
| **Logic Lab** | AND/OR/XOR/NAND/NOR/XNOR truth tables and half-adder sum/carry |
| **Field Notebook** | Local experiment snapshots and reflections, with JSON backup and restore |
| **A little letter** | A personal note for the engineer who keeps learning and making things |

Circuit Studio's component palette supports drag-and-drop placement of resistors, capacitors, inductors, diodes, independent sources, a finite-gain op-amp and three-terminal NPN/PNP BJTs. Its BJT worksheet calculates voltage-divider, fixed-base and emitter-stabilised common-emitter Q-points using an exact Thevenin reduction, including cutoff/active/saturation checks. The nonlinear circuit solver uses an isothermal Ebers-Moll model for DC, small-signal AC and transient analyses; output-characteristic curves can be generated for stepped base currents. Its schematic editor also supports moving parts, joining terminals into a shared net and disconnecting a terminal.

After a successful analysis, **Export report** downloads a self-contained HTML report containing the circuit, node potentials and component results. Open it and choose **Print → Save as PDF**.

## Start SPARK on Windows

1. Download or clone this repository.
2. Open the repository's root folder (the folder containing `Start-SPARK.bat`).
3. Double-click **Start-SPARK.bat**.
4. SPARK opens in your browser at a local address.

The launcher requires Python 3. It starts the server from the repository root, checks ports 8080–8090 and chooses the first available one, binds only to your own computer, then opens `/spark/`. Keep the server window open while using SPARK; close it to stop the server.

## Start it manually

From the repository root:

```powershell
python -m http.server 8080
```

Open `http://localhost:8080/spark/`.

Alternatively, if you start the server from inside the `spark/` folder, open `http://localhost:8080/`. A local web server is needed because browsers may block JavaScript modules opened directly with `file://`.

## Tests

From the `spark/` folder, run the zero-dependency test suite:

```bash
npm test
```

Requires Node.js 20+; tests use the built-in `node:test` runner. GitHub Actions also checks JavaScript syntax and runs the suite.

## GitHub Pages

The application lives under `/spark/`. If Pages is enabled and publishes the repository root on the chosen branch, the application URL ends in `/spark/`. Committing the app does not enable or change Pages settings automatically.

## Accuracy and scope

- SPARK is an educational ideal-component workbench, not calibrated lab equipment, certified design software or a safety tool for physical electronics.
- Circuit Studio uses modified nodal analysis. Supported components are resistors, capacitors, inductors, independent voltage/current sources, a simplified Shockley diode, an isothermal Ebers-Moll NPN/PNP BJT and a finite-open-loop-gain ideal op-amp. The BJT model uses user-set forward/reverse current gains, saturation current and thermal voltage; it omits Early effect, junction capacitances, high-level injection, breakdown, self-heating and manufacturer-specific Gummel-Poon parameter cards. The standalone Q-point worksheet uses the stated constant-VBE / fixed-beta approximation and an exact Thevenin equivalent; when the active-region trial predicts saturation it recomputes the load-line point with the supplied VCE(sat). The op-amp model does not include supply rails, output saturation, slew rate, input offset, bias current or output-current limits. It is not a transistor-level op-amp model.
- AC analysis linearises nonlinear diode and BJT devices around their DC bias points. BJT high-frequency roll-off is not represented because junction capacitances and transit-time effects are not included. Transient analysis uses backward Euler and does not include BJT charge-storage capacitances. This is SPICE-style teaching software, not a complete SPICE implementation.
- The Engineering Tutor is deterministic and offline, not a generative AI assistant. It supports ideal series/parallel RLC calculations, infers topology from wording, and lists assumptions. Its source magnitude is treated as peak voltage. Verify the actual wiring and whether the supplied source value is peak or RMS.
- The current component library does not yet include MOSFET models, transformer coupling, or general controlled sources.
- HOP simulates ARP resolution, DHCP Discover/Offer/Request/Acknowledgement, basic access VLAN segmentation and directly connected multi-router forwarding. It supports up to eight interfaces per router in the teaching model. It does not send real ICMP, ARP or DHCP packets. VLANs are simplified to one access VLAN per switch; trunk links, per-port VLAN tables and 802.1Q tagging are not modelled. Dynamic routing protocols, MAC learning tables, NAT, TCP and firewalls are also outside the current model.
- Network Toolkit uses a 32-bit IPv4 model and handles /31 point-to-point and /32 host routes. Its private/public label refers to RFC 1918 address space, not global routability or allocation status.
- Field Notebook, Circuit Studio's saved circuit and HOP's topology are stored locally in the current browser. Export backups before clearing site data. Data is not synced between browsers or devices.

## Project layout

```text
spark/
├── index.html
├── assets/                 Main SPARK interface and calculation library
├── circuit-studio/
│   ├── engine.mjs          MNA, device models, AC and transient calculations
│   ├── editor.mjs          schematic layout, net connection and disconnection helpers
│   ├── tutor.mjs           Offline RLC teaching calculations
│   ├── studio.mjs          Schematic editor, solver UI and report export
│   └── tests/              Solver and tutor tests
├── network-lab/
│   ├── index.html
│   ├── src/model.mjs       IPv4, ARP, DHCP, routing and topology model
│   ├── src/app.mjs         Network Lab browser interface
│   └── tests/              Model tests
├── tests/
└── package.json
```

**Keep learning. Keep building. Keep the spark.**

*SPARK 2.0 · MIT License (repository root).*
