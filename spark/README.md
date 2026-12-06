# ✳ SPARK — The Engineer's Desk

> **A farewell-for-now gift to the friend who loves computers, circuits and big questions.**

SPARK is a visual, offline-capable **Computer & Communications Engineering (CCE)** mini-workbench: six interactive instruments, a personal field notebook, and a letter to the future engineer. HOP is included as its dedicated Network Lab module. It works entirely in the browser, with no accounts, telemetry, API keys, npm dependencies, frameworks or build step.

## Instruments

| Lab | Interactive features |
| --- | --- |
| **Signal Studio** | Idealized oscilloscope, sine/square/triangle/sawtooth generator, frequency (5–120 Hz), amplitude, phase, period, RMS and Vpp |
| **Circuit Bench** | DC series/parallel resistor networks with adjustable source voltage and three components; accurate per-branch voltage, current and power |
| **Circuit Studio** | Natural-language circuit drafts, a draggable schematic editor with terminal-to-terminal wiring and disconnect tools, editable netlists, DC operating point, nonlinear Shockley diode model, small-signal AC sweep and backward-Euler transient simulation for R/L/C, diodes and independent sources |
| **Network Toolkit** | IPv4 CIDR explorer with network, broadcast, mask, wildcard, usable range, host count and binary display; correct /31 and /32 treatment |
| **HOP Network Lab** | Editable topologies, computers, switches, routers, IP/gateway configuration, animated simulated ping and diagnostic trace |
| **Logic Lab** | Two-bit gate simulator, AND/OR/XOR/NAND/NOR/XNOR truth tables and half-adder sum/carry |
| **Field Notebook** | Save lab snapshots and reflections to localStorage, delete notes and export a portable JSON backup |
| **A little letter** | A letter to someone who will keep learning and making things |

A theme switcher, keyboard quick-jump (**Ctrl/⌘ + K**), responsive layout and accessible labels complete the experience.

## Run it

From the repo root:

~~~bash
cd spark
python -m http.server 8080
~~~

Open http://localhost:8080. A local web server is needed for ES modules on most browsers; opening via file:// can block module imports.

To run the **zero-dependency test suite**:

~~~bash
cd spark
npm test
~~~

Requires Node 20+; the tests use built-in node:test.

## GitHub Pages

The application lives under /spark/, so if Pages is enabled for this repository and the branch is published, visit the /spark/ URL. Publishing a *feature branch* requires choosing that branch in Settings → Pages, or merging this folder onto the already-published branch. **This repository does not automatically change your existing Pages deployment.**

## Accuracy and scope

- This is an **educational ideal-component simulator**, not calibrated lab equipment or a safety tool for physical electronics.
- Circuit Studio is a SPICE-style teaching solver, not a complete SPICE implementation. It supports resistors, capacitors, inductors, independent voltage/current sources and a simplified Shockley diode model. AC analysis linearises diodes around the DC operating point; transient analysis uses backward Euler. Text parsing drafts a likely topology and visibly lists assumptions. The schematic editor supports moving components, merging nets by connecting two terminals, and splitting a terminal from its net. Uploaded images are references only; wires and symbols are not automatically recognised.
- The circuit bench uses ideal resistors and an ideal DC voltage source. All resistances must be strictly positive.
- Waveforms are idealized, with no distortion, aliasing model or noise. RMS values use closed-form ratios for zero-centered waves.
- Network calculations use a 32-bit IPv4 model and RFC 3021 for /31 point-to-point subnets. Private/public label refers specifically to RFC 1918 address space, *not* routability or IP allocation status. HOP is a separate teaching simulator: it models a limited topology and simulated ICMP-style ping; it does not send real packets.
- Notes are stored locally in the current browser. **Export before clearing site data.** Lab data never leaves the device.

## Architecture

~~~text
spark/
├── index.html            semantic single-page interface
├── assets/
│   ├── app.mjs           view navigation, instruments, scope rendering, notebook
│   ├── core.mjs          testable pure engineering calculations
│   ├── icon.svg          custom SPARK icon
│   └── style.css         responsive themeable design system
├── circuit-studio/       text-to-netlist circuit builder and SPICE-style teaching solver\n│   ├── engine.mjs          MNA, diode, AC and transient calculations\n│   ├── studio.mjs          editor, schematic, plots and browser UI\n│   ├── studio.css          responsive Circuit Studio design\n│   └── tests/              solver and parser unit tests\n├── network-lab/          HOP visual network simulator (independent module)
│   ├── index.html
│   ├── styles.css
│   ├── src/                topology, IPv4 and ping model + browser UI
│   └── tests/              HOP model unit tests
├── tests/
│   └── core.test.mjs     deterministic Node unit tests
├── package.json          zero-dependency npm test command
└── README.md
~~~

HOP opens from the SPARK sidebar and overview card. Its editor, model, local save and offline cache remain isolated under `network-lab/`; the original SPARK subnet toolkit and circuit bench are left intact. Start the server from `spark/` as described above, then choose **Network Lab**. Its standalone module URL is `http://localhost:8080/network-lab/` when serving that folder.

## Extend it

Good next experiments: richer SPICE device models, transformer and op-amp models, controlled sources, FFT spectrum, Karnaugh map simplification, and automatic schematic image recognition. Circuit Studio currently accepts an uploaded image as a visual reference; it does not claim to extract wires or components automatically.

The app is built from vanilla HTML, CSS and JavaScript because the best gift for a curious engineer is something they can truly **open, understand, modify and own**.

**Keep learning. Keep building. Keep the spark.**

*Gift edition · 1 December 2026 · MIT License (repository root).*
