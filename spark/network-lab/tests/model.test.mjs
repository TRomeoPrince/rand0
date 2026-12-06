import test from "node:test";
import assert from "node:assert/strict";
import {parseIPv4,ipToInt,intToIp,maskToPrefix,prefixToMask,subnet,arePeers,createPreset,findPath,simulatePing,validateLab,cloneLab} from "../src/model.mjs";

test("parses valid IPv4 and rejects malformed addresses",()=>{
  assert.deepEqual(parseIPv4("192.168.1.10"),[192,168,1,10]);
  for(const value of ["192.168.1","256.2.3.4","-1.1.1.1","hi","1.2.3.4.5","1.2.3.a","1.2.3.4/24"]) assert.equal(parseIPv4(value),null);
  assert.equal(parseIPv4(null),null);
});
test("round-trips the full unsigned IPv4 range",()=>{
  for(const ip of ["0.0.0.0","127.0.0.1","192.168.10.5","255.255.255.255"]) assert.equal(intToIp(ipToInt(ip)),ip);
  assert.equal(intToIp(-1),null);
});
test("recognises CIDR and contiguous dotted masks",()=>{
  assert.equal(maskToPrefix("/24"),24);
  assert.equal(maskToPrefix("24"),24);
  assert.equal(maskToPrefix("255.255.254.0"),23);
  assert.equal(maskToPrefix("255.255.255.255"),32);
  assert.equal(maskToPrefix("0.0.0.0"),0);
  assert.equal(maskToPrefix("255.0.255.0"),null);
  assert.equal(maskToPrefix("/33"),null);
  assert.equal(prefixToMask(24),"255.255.255.0");
  assert.equal(prefixToMask(0),"0.0.0.0");
  assert.equal(prefixToMask(32),"255.255.255.255");
});
test("calculates /24 network, broadcast and usable range",()=>{
  const n=subnet("192.168.10.42","/24");
  assert.equal(n.network,"192.168.10.0");
  assert.equal(n.broadcast,"192.168.10.255");
  assert.equal(n.first,"192.168.10.1");
  assert.equal(n.last,"192.168.10.254");
  assert.equal(n.cidr,"192.168.10.0/24");
  assert.equal(n.usable,254);
});
test("handles /31 and /32 host addressing",()=>{
  const a=subnet("10.0.0.0","/31");
  assert.equal(a.usable,2);
  assert.equal(a.broadcast,"10.0.0.1");
  const b=subnet("10.0.0.22","/32");
  assert.equal(b.usable,1);
  assert.equal(b.first,"10.0.0.22");
  assert.equal(b.last,"10.0.0.22");
});
test("detects peer addressing in both directions",()=>{
  assert.equal(arePeers({ip:"10.0.0.1",mask:"/24"},{ip:"10.0.0.2",mask:"/24"}),true);
  assert.equal(arePeers({ip:"10.0.0.1",mask:"/24"},{ip:"10.0.1.2",mask:"/24"}),false);
});
test("local LAN ping succeeds through a switch",()=>{
  const l=createPreset("lan"),result=simulatePing(l,l.from,l.to);
  assert.equal(result.ok,true);
  assert.deepEqual(result.path,["pc-a","sw-a","pc-b"]);
  assert.match(result.summary,/reply/i);
  assert.equal(result.steps.at(-1).kind,"success");
});
test("local LAN can reach the second destination",()=>{
  const l=createPreset("lan");
  assert.equal(simulatePing(l,"pc-a","pc-c").ok,true);
});
test("cross-subnet ping succeeds through one correctly configured router",()=>{
  const l=createPreset("routed"),r=simulatePing(l,l.from,l.to);
  assert.equal(r.ok,true);
  assert.deepEqual(r.path,["pc-a","sw-a","r-a","sw-b","pc-b"]);
  assert.ok(r.steps.some(s=>s.title.includes("Router")));
});
test("broken preset fails for incorrect source gateway",()=>{
  const l=createPreset("broken"),r=simulatePing(l,l.from,l.to);
  assert.equal(r.ok,false);
  assert.match(r.reason,/default gateway/i);
});
test("repairing the gateway fixes the troubleshooting challenge",()=>{
  const l=createPreset("broken");
  l.devices[0].gateway="192.168.10.1";
  assert.equal(simulatePing(l,l.from,l.to).ok,true);
});
test("destination needs a return gateway",()=>{
  const l=createPreset("routed");
  l.devices.at(-1).gateway="";
  const r=simulatePing(l,l.from,l.to);
  assert.equal(r.ok,false);
  assert.match(r.reason,/echo reply/i);
});
test("router requires an interface in each subnet",()=>{
  const l=createPreset("routed");
  l.devices.find(d=>d.type==="router").ifaces[1].ip="172.18.0.1";
  const r=simulatePing(l,l.from,l.to);
  assert.equal(r.ok,false);
  assert.match(r.reason,/interface/i);
});
test("an unplugged LAN cannot send a packet",()=>{
  const l=createPreset("lan");l.links=[];
  assert.equal(findPath(l,"pc-a","pc-b"),null);
  assert.equal(simulatePing(l,"pc-a","pc-b").ok,false);
});
test("host devices cannot act as transit routers",()=>{
  const l=createPreset("lan");
  l.links=[{a:"pc-a",b:"pc-c"},{a:"pc-c",b:"pc-b"}];
  assert.equal(findPath(l,"pc-a","pc-b"),null);
});
test("local networks must not transit a router",()=>{
  const l=createPreset("routed");
  assert.equal(findPath(l,"pc-a","pc-b",false),null);
});
test("rejects duplicate IPs and malformed source masks at ping time",()=>{
  const l=createPreset("lan");
  l.devices[2].ip=l.devices[0].ip;
  assert.match(simulatePing(l,l.from,l.to).reason,/same IPv4 address/);
  l.devices[2].ip="192.168.10.20";
  l.devices[0].mask="255.255.0.255";
  assert.equal(simulatePing(l,l.from,l.to).ok,false);
});
test("validates and normalises imported labs",()=>{
  const l=createPreset("lan");
  const validated=validateLab(l);
  assert.equal(validated.devices.length,4);
  assert.equal(validated.links.length,3);
  assert.equal(validateLab({...l,preset:"unknown"}).preset,"custom");
  assert.throws(()=>validateLab({devices:[],links:[{a:"a",b:"b"}]}),/Invalid link/);
  assert.throws(()=>validateLab({...l,devices:[...l.devices,l.devices[0]]}),/duplicate device/i);
  assert.throws(()=>validateLab({...l,links:[...l.links,l.links[0]]}),/Duplicate link/);
});
test("limits imported data to safe topology sizes",()=>{
  const l=createPreset("lan");
  assert.throws(()=>validateLab({...l,devices:Array(36).fill(l.devices[0])}),/35-device/);
  assert.throws(()=>validateLab({...l,devices:[{...l.devices[0],x:Infinity}]}),/coordinates/i);
  assert.throws(()=>validateLab(null),/Not a HOP lab/);
});
test("cloneLab does not mutate the original",()=>{
  const first=createPreset("lan"),copy=cloneLab(first);
  copy.devices[0].name="Changed";
  assert.notEqual(first.devices[0].name,copy.devices[0].name);
});

test("router interface subnet mask must allow the returning host",()=>{
  const l=createPreset("routed");
  l.devices.find(d=>d.type==="router").ifaces[0].mask="/32";
  const r=simulatePing(l,l.from,l.to);
  assert.equal(r.ok,false);
  assert.match(r.reason,/interface/i);
});
test("ordinary /24 network or broadcast addresses cannot be host IPs",()=>{
  const l=createPreset("lan");
  l.devices[0].ip="192.168.10.0";
  assert.match(simulatePing(l,l.from,l.to).reason,/broadcast address/);
  l.devices[0].ip="192.168.10.255";
  assert.match(simulatePing(l,l.from,l.to).reason,/broadcast address/);
});
