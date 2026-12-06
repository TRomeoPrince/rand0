# HOP — SPARK Network Lab

HOP is SPARK's interactive networking module. Open **Network Lab** from the SPARK sidebar or overview screen.

Build a topology, add computers/switches/routers, configure IPv4 addresses and gateways, simulate a ping, and inspect the diagnostic trace. The three starter labs cover a local LAN, routed LANs, and a deliberately broken gateway.

## Run

From the repository root:

```bash
python -m http.server 8080
```

Open `http://localhost:8080/spark/` and choose **Network Lab**, or open `http://localhost:8080/spark/network-lab/` directly.

If serving from inside the `spark/` folder, open `http://localhost:8080/network-lab/`.

## Tests

From the `spark/` directory:

```bash
npm test
node --check network-lab/src/model.mjs
node --check network-lab/src/app.mjs
```

HOP's tests are included in SPARK's normal `npm test` and GitHub Actions checks.

## Scope

HOP is an educational model, not a real network scanner or packet emulator. It does not send ICMP traffic. It simulates a connected topology with switches, statically configured hosts, and one router between two subnets. Its local topology save and JSON import/export remain inside the HOP module; the existing SPARK labs and Field Notebook are not changed by using it.

The original standalone HOP project remains at [TRomeoPrince/rnd2](https://github.com/TRomeoPrince/rnd2). This folder contains the SPARK-integrated copy.
