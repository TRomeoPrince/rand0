# HOP — SPARK Network Lab

HOP is SPARK's interactive networking module. Open **Network Lab** from the SPARK sidebar or overview screen.

## What it can simulate

- Add and connect computers, switches and routers; drag devices to arrange a topology.
- Configure IPv4 addresses, masks, gateways, access VLAN IDs and router interfaces.
- Separate access VLANs and route between VLANs through appropriately addressed router interfaces.
- Configure simple DHCP pools on router interfaces and request a lease from a host. HOP traces the four DHCP DORA stages and avoids addresses already assigned to visible hosts and router interfaces.
- Run a simulated ping with ARP request/reply steps, switch forwarding and multi-router forwarding over directly connected subnets.
- Save the topology locally and import/export a validated JSON backup.

Routers can have two to eight interfaces. The routing model checks that each adjacent host/router pair has compatible interface addressing, and that the source and destination default gateways point at the correct edge-router interfaces.

## Run

From the repository root, run:

```powershell
python -m http.server 8080
```

Open `http://localhost:8080/spark/` and choose **Network Lab**, or open `http://localhost:8080/spark/network-lab/` directly.

On Windows, the repository-root `Start-SPARK.bat` launcher can start the local server and open SPARK automatically.

If serving from inside the `spark/` folder, open `http://localhost:8080/network-lab/`.

## Tests

From the `spark/` directory:

```bash
npm test
node --check network-lab/src/model.mjs
node --check network-lab/src/app.mjs
```

HOP's model tests are included in SPARK's normal `npm test` and GitHub Actions checks.

## Scope

HOP is an educational model, not a real network scanner or packet emulator. It does not send ICMP, ARP or DHCP traffic. Its ARP and DHCP messages are explanatory simulated steps; it does not maintain real MAC-address tables or lease timers. Multi-router forwarding is limited to directly connected subnets and does not implement static route tables, RIP, OSPF, BGP or other routing protocols. VLANs, NAT, TCP, firewalls and wireless behaviour are not modelled.

The local topology save and JSON import/export remain inside the HOP module. The original standalone HOP project remains at [TRomeoPrince/rnd2](https://github.com/TRomeoPrince/rnd2); this folder contains the SPARK-integrated copy.
