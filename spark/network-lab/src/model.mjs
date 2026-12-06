/**
 * HOP / model.mjs
 * Pure, deterministic IPv4 helpers and a deliberately scoped teaching simulator.
 * No DOM, no storage, no network access.
 */

const DOTTED = /^\d{1,3}(?:\.\d{1,3}){3}$/;
export const LAB_NAMES = Object.freeze({
  lan: "The local neighbourhood",
  routed: "Across the bridge",
  broken: "The missing gateway"
});

export function parseIPv4(value) {
  if (typeof value !== "string" || !DOTTED.test(value.trim())) return null;
  const parts = value.trim().split(".").map(Number);
  return parts.every(n => Number.isInteger(n) && n >= 0 && n <= 255) ? parts : null;
}

export function ipToInt(ip) {
  const p = Array.isArray(ip) ? ip : parseIPv4(ip);
  return p ? (((p[0] * 16777216) + (p[1] << 16) + (p[2] << 8) + p[3]) >>> 0) : null;
}

export function intToIp(n) {
  if (!Number.isInteger(n) || n < 0 || n > 0xffffffff) return null;
  return [(n >>> 24),((n >>> 16) & 255),((n >>> 8) & 255),(n & 255)].join(".");
}

export function maskToPrefix(input) {
  if (typeof input !== "string" && typeof input !== "number") return null;
  const text = String(input).trim();
  if (/^\/?\d{1,2}$/.test(text)) {
    const n = Number(text.replace("/", ""));
    return n >= 0 && n <= 32 ? n : null;
  }
  const num = ipToInt(text);
  if (num === null) return null;
  let sawZero = false, count = 0;
  for (let bit = 31; bit >= 0; bit--) {
    const on = (num >>> bit) & 1;
    if (!on) sawZero = true;
    else if (sawZero) return null;
    else count++;
  }
  return count;
}

export function prefixToMask(prefix) {
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > 32) return null;
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  return intToIp(mask);
}

export function subnet(ip, mask) {
  const address = ipToInt(ip);
  const prefix = maskToPrefix(mask);
  if (address === null || prefix === null) return null;
  const maskInt = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  const network = (address & maskInt) >>> 0;
  const wildcard = (~maskInt) >>> 0;
  const broadcast = (network | wildcard) >>> 0;
  const usable = prefix === 32 ? 1 : prefix === 31 ? 2 : Math.max(0,2 ** (32 - prefix) - 2);
  const first = prefix >= 31 ? network : (network + 1) >>> 0;
  const last = prefix >= 31 ? broadcast : (broadcast - 1) >>> 0;
  return {
    ip: intToIp(address), prefix, mask: intToIp(maskInt), cidr: intToIp(network) + "/" + prefix,
    network: intToIp(network), broadcast: intToIp(broadcast), first: intToIp(first),
    last: intToIp(last), usable, networkInt: network, broadcastInt: broadcast
  };
}

export function arePeers(a,b) {
  const first = subnet(a.ip,a.mask), second = subnet(b.ip,b.mask);
  if (!first || !second) return false;
  const aIp = ipToInt(a.ip), bIp = ipToInt(b.ip);
  return aIp >= second.networkInt && aIp <= second.broadcastInt &&
    bIp >= first.networkInt && bIp <= first.broadcastInt;
}

const host = (id,name,x,y,ip,mask="255.255.255.0",gateway="") =>
  ({id,type:"host",name,x,y,ip,mask,gateway,vlan:1});
const sw = (id,name,x,y) => ({id,type:"switch",name,x,y,vlan:1});
const defaultDhcpPool = ip => {
  const parts = String(ip || "").split(".");
  if (parts.length !== 4) return {enabled:false,start:"",end:""};
  const base = parts.slice(0,3).join(".");
  return {enabled:true,start:base+".100",end:base+".150"};
};
const router = (id,name,x,y,left,right) => ({id,type:"router",name,x,y,
  ifaces:[{ip:left,mask:"255.255.255.0",vlan:1,dhcp:defaultDhcpPool(left)},
          {ip:right,mask:"255.255.255.0",vlan:1,dhcp:defaultDhcpPool(right)}]});

export function createPreset(preset="lan") {
  const key = Object.hasOwn(LAB_NAMES,preset) ? preset : "lan";
  if (key === "lan") return {
    preset:key, name:LAB_NAMES[key], from:"pc-a",to:"pc-b",
    devices:[
      host("pc-a","Studio PC",185,245,"192.168.10.10"),
      sw("sw-a","Main switch",490,285),
      host("pc-b","Laptop",790,145,"192.168.10.20"),
      host("pc-c","Lab PC",790,425,"192.168.10.30")
    ],
    links:[{a:"pc-a",b:"sw-a"},{a:"sw-a",b:"pc-b"},{a:"sw-a",b:"pc-c"}]
  };
  const broken = key === "broken";
  return {
    preset:key,name:LAB_NAMES[key],from:"pc-a",to:"pc-b",
    devices:[
      host("pc-a","Studio PC",120,285,"192.168.10.10","255.255.255.0",broken?"192.168.10.254":"192.168.10.1"),
      sw("sw-a","Switch A",318,285),
      router("r-a","Gateway",510,285,"192.168.10.1","10.0.20.1"),
      sw("sw-b","Switch B",707,285),
      host("pc-b","Remote PC",884,285,"10.0.20.20","255.255.255.0","10.0.20.1")
    ],
    links:[{a:"pc-a",b:"sw-a"},{a:"sw-a",b:"r-a"},{a:"r-a",b:"sw-b"},{a:"sw-b",b:"pc-b"}]
  };
}

export function findPath(lab,source,target,allowRouter=true) {
  if (!lab || source===target) return source===target?[source]:null;
  const lookup = new Map(lab.devices.map(d=>[d.id,d]));
  if (!lookup.has(source) || !lookup.has(target)) return null;
  const queue = [[source]],seen = new Set([source]);
  while (queue.length) {
    const path = queue.shift(),at=path[path.length-1];
    if (at === target) return path;
    for (const link of lab.links) {
      const next=link.a===at?link.b:link.b===at?link.a:null;
      if (!next || seen.has(next)) continue;
      const node=lookup.get(next);
      if (!node) continue;
      if (next !== target && node.type==="host") continue; // hosts aren't switches
      if (!allowRouter && node.type==="router") continue;
      seen.add(next);queue.push([...path,next]);
    }
  }
  return null;
}

function sameVlan(a,b){return Number(a?.vlan??1)===Number(b?.vlan??1);}
function interfacePair(a,b) {
  if (a.type === "router" && b.type === "router") {
    for (const left of a.ifaces || []) for (const right of b.ifaces || []) {
      if (arePeers(left,right) && sameVlan(left,right)) return {a:left,b:right};
    }
    return null;
  }
  if (a.type === "router") {
    const iface=(a.ifaces||[]).find(candidate=>arePeers(candidate,b)&&sameVlan(candidate,b));
    return iface?{a:iface,b}:null;
  }
  if (b.type === "router") {
    const iface=(b.ifaces||[]).find(candidate=>arePeers(a,candidate)&&sameVlan(a,candidate));
    return iface?{a,b:iface}:null;
  }
  return arePeers(a,b)&&sameVlan(a,b)?{a,b}:null;
}

export function simulatePing(lab,sourceId,targetId) {
  const lookup=new Map((lab?.devices||[]).map(d=>[d.id,d]));
  const src=lookup.get(sourceId),dst=lookup.get(targetId);
  const steps=[];
  const add=(title,detail,kind="info")=>steps.push({title,detail,kind});
  const fail=(reason,path=[])=>{
    add("Packet stopped",reason,"fail");
    return {ok:false,protocol:"ICMP",summary:"Destination unreachable",reason,path,steps};
  };
  if (!src || !dst || src.type!=="host" || dst.type!=="host" || sourceId===targetId)
    return fail("Choose two different computers.");
  const srcNet=subnet(src.ip,src.mask),dstNet=subnet(dst.ip,dst.mask);
  if (!srcNet) return fail(src.name+" has an invalid IPv4 address or subnet mask.",[src.id]);
  if (!dstNet) return fail(dst.name+" has an invalid IPv4 address or subnet mask.",[src.id]);
  if (srcNet.prefix<31 && (srcNet.ip===srcNet.network || srcNet.ip===srcNet.broadcast))
    return fail(src.name+" uses a network or broadcast address, not an assignable host IP.",[src.id]);
  if (dstNet.prefix<31 && (dstNet.ip===dstNet.network || dstNet.ip===dstNet.broadcast))
    return fail(dst.name+" uses a network or broadcast address, not an assignable host IP.",[src.id]);
  if (src.ip===dst.ip) return fail("Both computers use the same IPv4 address. Give each device a unique address.",[src.id]);

  const isSameNetwork=arePeers(src,dst);
  const path=findPath(lab,src.id,dst.id,!isSameNetwork);
  add("Echo request created",src.name+" wants to reach "+dst.ip+".");
  if (!path) return fail(isSameNetwork?
    "These computers share a subnet but have no layer-2 link. Connect them through a switch.":
    "There is no physical route between these networks. Connect both LANs through routers.",[src.id]);

  const routers=path.map(id=>lookup.get(id)).filter(node=>node?.type==="router");
  let routePairs=[];
  if (isSameNetwork) {
    if(!sameVlan(src,dst)) return fail("The computers are in different VLANs. They need a router or a matching access VLAN to communicate.",[src.id]);
    if(path.some(id=>lookup.get(id)?.type==="switch"&&!sameVlan(lookup.get(id),src)))
      return fail("A switch on this path uses a different access VLAN. Check the switch VLAN ID.",[src.id]);
    add("Local subnet recognised",dst.ip+" is local to "+srcNet.cidr+" on VLAN "+Number(src.vlan??1)+". No gateway is needed.");
  } else {
    if (!routers.length) return fail("The destination is on another subnet, but no router is on the path.",[src.id]);
    const segments=[src,...routers,dst];
    for(let i=0;i<segments.length-1;i++){
      const pair=interfacePair(segments[i],segments[i+1]);
      if(!pair) return fail("No matching connected interface or VLAN exists between "+segments[i].name+" and "+segments[i+1].name+". Check router interface addresses, masks and VLAN IDs.",[src.id]);
      const startIndex=path.indexOf(segments[i].id);
      const endIndex=path.indexOf(segments[i+1].id,startIndex+1);
      const segmentPath=path.slice(startIndex,endIndex+1);
      if(segmentPath.some(id=>lookup.get(id)?.type==="switch"&&!sameVlan(lookup.get(id),pair.a)))
        return fail("A switch on the route uses a different access VLAN. Check the VLAN IDs along this network segment.",[src.id]);
      routePairs.push(pair);
    }
    const firstGateway=routePairs[0].b.ip;
    const lastGateway=routePairs.at(-1).a.ip;
    if(!src.gateway || !parseIPv4(src.gateway) || src.gateway!==firstGateway)
      return fail(src.name+"'s default gateway must be "+firstGateway+" (the first router interface in its subnet).",[src.id]);
    if(!dst.gateway || !parseIPv4(dst.gateway) || dst.gateway!==lastGateway)
      return fail(dst.name+"'s default gateway must be "+lastGateway+" so the echo reply can return.",[src.id]);
    add("Route selected",routers.length+" router(s) connect "+srcNet.cidr+" to "+dstNet.cidr+".");
  }

  const firstHop=isSameNetwork?dst:routers[0];
  const firstHopIp=isSameNetwork?dst.ip:routePairs[0].b.ip;
  add("ARP request",src.name+" broadcasts: who has "+firstHopIp+"? The request stays on the local LAN.");
  add("ARP reply",firstHop.name+" answers with its simulated MAC address.");
  let routerIndex=0;
  for(const id of path.slice(1)){
    const node=lookup.get(id);
    if(node.type==="switch") add("Switch forwards the frame",node.name+" carries it to the next link.");
    else if(node.type==="router"){
      const pairIndex=routerIndex;
      const nextRouter=routers[routerIndex+1];
      const nextHopIp=nextRouter?routePairs[pairIndex+1].b.ip:dst.ip;
      add("Router forwards between LANs",node.name+" routes the packet using its connected interface toward "+nextHopIp+".");
      add("ARP request",node.name+" resolves the next-hop address "+nextHopIp+" on its outgoing network.");
      add("ARP reply","The next hop answers with its simulated MAC address.");
      routerIndex++;
    } else if(node.type==="host") add("Echo request delivered",node.name+" receives the ICMP echo request.");
  }
  add("Echo reply returns",dst.name+" sends a simulated reply back along the valid route.","success");
  return {ok:true,protocol:"ICMP",summary:"Reply received",reason:"The two hosts can communicate in this teaching model.",path,steps};
}

export function simulateDHCP(lab,hostId) {
  const lookupDevice=(source,id)=>(source?.devices||[]).find(device=>device.id===id);
  const host=(lab?.devices||[]).find(d=>d.id===hostId && d.type==="host");
  const steps=[];
  const fail=reason=>({ok:false,protocol:"DHCP",summary:"No DHCP lease",reason,steps:[...steps,{title:"DHCP stopped",detail:reason,kind:"fail"}]});
  if(!host) return fail("Select a computer before requesting a lease.");
  const servers=(lab.devices||[]).filter(d=>d.type==="router").flatMap(router=>
    (router.ifaces||[]).filter(iface=>arePeers(host,iface)&&sameVlan(host,iface)).map(iface=>({router,iface})))
    .filter(({router})=>{
      const path=findPath(lab,host.id,router.id,true);
      return path && path.every(id=>lookupDevice(lab,id)?.type!=="switch"||sameVlan(lookupDevice(lab,id),host));
    });
  if(!servers.length) return fail("No router DHCP server is reachable on this computer's local subnet.");
  if(servers.length>1) return fail("More than one DHCP server is reachable. This teaching model needs one server per LAN.");
  const {router,iface}=servers[0];
  const pool=iface.dhcp||defaultDhcpPool(iface.ip);
  if(pool.enabled===false) return fail(router.name+" has DHCP disabled on this interface.");
  const start=ipToInt(pool.start),end=ipToInt(pool.end);
  const network=subnet(iface.ip,iface.mask);
  if(start===null||end===null||!network||start>end) return fail("The DHCP pool has an invalid address range.");
  const networkStart=ipToInt(network.first),networkEnd=ipToInt(network.last);
  if(start<networkStart||end>networkEnd) return fail("The DHCP pool must stay inside the interface subnet's usable host range.");
  const used=new Set();
  for(const device of lab.devices||[]){
    if(device.type==="host" && device.id!==host.id && parseIPv4(device.ip)) used.add(device.ip);
    if(device.type==="router") for(const item of device.ifaces||[]) if(parseIPv4(item.ip)) used.add(item.ip);
  }
  let address=null;
  for(let candidate=start;candidate<=end && candidate-start<4096;candidate++){
    const ip=intToIp(candidate);
    if(!used.has(ip)){address=ip;break;}
  }
  if(!address) return fail("No free addresses remain in the configured DHCP pool.");
  steps.push({title:"DHCP Discover",detail:host.name+" broadcasts a request for network configuration on VLAN "+Number(host.vlan??1)+"."});
  steps.push({title:"DHCP Offer",detail:router.name+" offers "+address+" with mask "+iface.mask+" and gateway "+iface.ip+"."});
  steps.push({title:"DHCP Request",detail:host.name+" requests the offered address."});
  steps.push({title:"DHCP Acknowledgement",detail:router.name+" confirms the lease. The simulated lease duration is 24 hours.",kind:"success"});
  return {ok:true,protocol:"DHCP",summary:"Lease assigned",reason:"The host received a simulated DHCP lease.",address,mask:iface.mask,gateway:iface.ip,routerId:router.id,leaseSeconds:86400,steps};
}

function textField(value,max=48) {
  return typeof value==="string" ? value.trim().slice(0,max) : "";
}
export function validateLab(data) {
  if (!data || typeof data!=="object" || !Array.isArray(data.devices) || !Array.isArray(data.links))
    throw new Error("Not a HOP lab. Expected devices and links.");
  if (data.devices.length>35 || data.links.length>65)
    throw new Error("This lab is larger than the 35-device / 65-link safety limit.");
  const ids=new Set(), devices=[];
  for (const raw of data.devices) {
    if (!raw || typeof raw!=="object" || !["host","switch","router"].includes(raw.type))
      throw new Error("Unknown device type.");
    const id=textField(raw.id,64);
    if (!/^[a-zA-Z0-9_-]{1,64}$/.test(id) || ids.has(id)) throw new Error("Invalid or duplicate device ID.");
    ids.add(id);
    const x=Number(raw.x),y=Number(raw.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error("Invalid device coordinates.");
    const d={id,type:raw.type,name:textField(raw.name)||raw.type,x:Math.max(60,Math.min(940,x)),y:Math.max(65,Math.min(490,y))};
    if (raw.type==="host") Object.assign(d,{ip:textField(raw.ip,20),mask:textField(raw.mask,20),gateway:textField(raw.gateway,20),dhcp:Boolean(raw.dhcp),vlan:Number(raw.vlan??1)});
    if (raw.type==="switch") d.vlan=Number(raw.vlan??1);
    if (["host","switch"].includes(raw.type) && (!Number.isInteger(d.vlan)||d.vlan<1||d.vlan>4094)) throw new Error("VLAN IDs must be integers from 1 to 4094.");
    if (raw.type==="router") {
      if (!Array.isArray(raw.ifaces) || raw.ifaces.length<2 || raw.ifaces.length>8) throw new Error("A router needs between two and eight interfaces.");
      d.ifaces=raw.ifaces.map(v=>{
        const ip=textField(v?.ip,20);
        const vlan=Number(v?.vlan??1);
        if(!Number.isInteger(vlan)||vlan<1||vlan>4094) throw new Error("Router VLAN IDs must be integers from 1 to 4094.");
        return {ip,mask:textField(v?.mask,20),vlan,dhcp:{
          enabled:v?.dhcp?.enabled!==false,
          start:textField(v?.dhcp?.start,20)||defaultDhcpPool(ip).start,
          end:textField(v?.dhcp?.end,20)||defaultDhcpPool(ip).end
        }};
      });
    }
    devices.push(d);
  }
  const linkKeys=new Set(),links=[];
  for (const l of data.links) {
    if (!l || !ids.has(l.a) || !ids.has(l.b) || l.a===l.b)
      throw new Error("Invalid link endpoint.");
    const key=[l.a,l.b].sort().join(":");
    if (linkKeys.has(key)) throw new Error("Duplicate link.");
    linkKeys.add(key);
    links.push({a:l.a,b:l.b});
  }
  const hosts=devices.filter(d=>d.type==="host");
  return {
    name:textField(data.name,64)||"My network",preset:Object.hasOwn(LAB_NAMES,data.preset)?data.preset:"custom",
    devices,links,from:hosts.some(d=>d.id===data.from)?data.from:(hosts[0]?.id||""),
    to:hosts.some(d=>d.id===data.to)?data.to:(hosts[1]?.id||hosts[0]?.id||"")
  };
}
export function cloneLab(lab) { return validateLab(JSON.parse(JSON.stringify(lab))); }
