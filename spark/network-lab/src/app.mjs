import {LAB_NAMES,createPreset,validateLab,simulatePing,simulateDHCP,subnet} from "./model.mjs";

const $ = id => document.getElementById(id);
const KEY = "hop.pocket-network.v1";
const NS = "http://www.w3.org/2000/svg";
const clamp = (n,min,max) => Math.max(min,Math.min(max,n));
const esc = x => String(x ?? "").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const hostDevices = () => lab.devices.filter(d=>d.type==="host");
const getDevice = id => lab.devices.find(d=>d.id===id);
const edgeKey = (a,b) => [a,b].sort().join("~");
const prefersStill = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
let lab=loadLab();
let selected=null,selectedLink=null,connectMode=false,connectFrom=null,drag=null;
let trace=null,activePath=[],badNode=null,runToken=0,flashTimer=null;

function loadLab(){
  try{
    const raw=localStorage.getItem(KEY);
    if(raw) return validateLab(JSON.parse(raw));
  }catch(e){ console.warn("Could not restore the HOP lab",e); }
  return createPreset("lan");
}
function persist(){
  try{
    localStorage.setItem(KEY,JSON.stringify(lab));
    $("saveStatus").textContent="● Stored on this device";
    $("saveStatus").classList.remove("error");
  }catch(e){
    $("saveStatus").textContent="! Could not save — export a backup";
    $("saveStatus").classList.add("error");
    flash("Saving failed. You can still export a copy.");
  }
}
function flash(message){
  const el=$("feedback");
  el.textContent=message;
  clearTimeout(flashTimer);
  flashTimer=setTimeout(()=>{if(el.textContent===message)el.textContent="";},4200);
}
function clearRun(){
  runToken++;
  trace=null;activePath=[];badNode=null;
  $("pingBtn").disabled=false;
  $("pingBtnText").textContent="Run simulation";
  $("packetLayer").replaceChildren();
}
function freshRender(){
  render();
  persist();
}
function displayPreset(){
  document.querySelectorAll("[data-preset]").forEach(el=>el.classList.toggle("is-active",el.dataset.preset===lab.preset));
}
function render(){
  $("labTitle").textContent=lab.name;
  $("canvasName").textContent=lab.name;
  $("deviceCount").textContent=lab.devices.length+" device"+(lab.devices.length===1?"":"s");
  $("linkCount").textContent=lab.links.length+" active link"+(lab.links.length===1?"":"s");
  const isConnecting=connectMode;
  $("connectBtn").classList.toggle("active",isConnecting);
  $("connectBtn").setAttribute("aria-pressed",String(isConnecting));
  $("canvasBody").classList.toggle("connecting",isConnecting);
  $("canvasMode").classList.toggle("connect-mode",isConnecting);
  $("canvasMode").textContent=isConnecting?"◌ CONNECT MODE":"● SELECT MODE";
  $("canvasToast").textContent=isConnecting?
    (connectFrom?"Now choose the second device to connect.":"Choose the first device to connect.") :
    "Drag devices to move them. Select one to edit.";
  displayPreset();
  renderNetwork();
  renderHostChoices();
  renderInspector();
  renderTrace();
  renderSubnet();
}
function renderNetwork(){
  const linkLayer=$("networkLinks"),nodeLayer=$("networkNodes");
  const onPath=new Set(activePath.slice(1).map((id,i)=>edgeKey(activePath[i],id)));
  linkLayer.innerHTML=lab.links.map((link,i)=>{
    const a=getDevice(link.a),b=getDevice(link.b);
    if(!a||!b)return "";
    const sel=i===selectedLink, highlighted=onPath.has(edgeKey(link.a,link.b));
    return '<g class="link-group"><line x1="'+a.x+'" y1="'+a.y+'" x2="'+b.x+'" y2="'+b.y+'" class="network-link '+(highlighted?"route-active ":"")+(sel?"link-selected":"")+'"/>'+
      '<line x1="'+a.x+'" y1="'+a.y+'" x2="'+b.x+'" y2="'+b.y+'" class="link-hit" data-link-index="'+i+'" tabindex="0" role="button" aria-label="Select link '+esc(a.name)+' to '+esc(b.name)+'"/></g>';
  }).join("");
  nodeLayer.innerHTML=lab.devices.map(d=>{
    const active=d.id===selected,primary=d.id===connectFrom,problem=d.id===badNode;
    const label=esc(d.name.length>16?d.name.slice(0,15)+"…":d.name);
    const address=d.type==="host"?esc(d.ip):d.type==="router"?"2 IP interfaces":"Layer 2";
    const icon=d.type==="host"?
      '<rect x="-22" y="-30" width="44" height="31" rx="4"/><path d="M-13 10h26M0 2v8M-9 10h18"/>' :
      d.type==="switch"?
      '<rect x="-24" y="-20" width="48" height="29" rx="6"/><circle cx="-13" cy="-6" r="2"/><circle cx="-5" cy="-6" r="2"/><circle cx="3" cy="-6" r="2"/><path d="M-13 3h26"/>' :
      '<circle cx="0" cy="-9" r="23"/><path d="M-14-9h28m-7-8 7 8-7 8M0-20v22m-7-15 7-7 7 7"/>';
    return '<g class="node '+d.type+(active?" selected":"")+(primary?" primary":"")+(problem?" problem":"")+'" transform="translate('+d.x+' '+d.y+')" data-node="'+esc(d.id)+'" tabindex="0" role="button" aria-label="'+esc(d.type+" "+d.name+" "+address)+'">'+
      '<ellipse class="node-shadow" cx="0" cy="43" rx="51" ry="13"/>'+
      '<circle class="node-halo" cy="-10" r="54"/><circle class="node-inner" cy="-10" r="39"/>'+
      '<g class="node-icon">'+icon+'</g><circle class="node-indicator" cx="37" cy="24" r="8"/>'+
      '<text class="node-name" y="72">'+label+'</text><text class="node-ip" y="93">'+address+'</text></g>';
  }).join("");
}
function renderHostChoices(){
  const hosts=hostDevices();
  if(!hosts.some(d=>d.id===lab.from))lab.from=hosts[0]?.id||"";
  if(!hosts.some(d=>d.id===lab.to))lab.to=hosts.find(d=>d.id!==lab.from)?.id||hosts[0]?.id||"";
  const options=hosts.map(d=>'<option value="'+esc(d.id)+'">'+esc(d.name)+'</option>').join("");
  $("fromSelect").innerHTML=options;
  $("toSelect").innerHTML=options;
  $("fromSelect").value=lab.from;
  $("toSelect").value=lab.to;
  $("pingBtn").disabled=hosts.length<2||lab.from===lab.to;
}
function field(label,key,value,extra=""){
  return '<label class="form-field"><span>'+esc(label)+'</span><input name="'+esc(key)+'" value="'+esc(value)+'" '+extra+' spellcheck="false" autocomplete="off"></label>';
}
function renderInspector(){
  const el=$("inspector"),device=getDevice(selected);
  if(selectedLink!==null && lab.links[selectedLink]){
    const l=lab.links[selectedLink],a=getDevice(l.a),b=getDevice(l.b);
    el.innerHTML='<div class="inspector-title"><span class="inspector-icon">⌁</span><div><strong>Selected connection</strong><small>Physical link</small></div></div>'+
      '<div class="inspector-note">'+esc(a?.name||l.a)+' ↔ '+esc(b?.name||l.b)+'<br>Links connect devices in this simulated topology.</div>'+
      '<div class="inspector-actions"><span class="inspector-tag">LINK / '+(selectedLink+1)+'</span><button class="remove-btn" id="removeSelected">Remove link</button></div>';
    $("removeSelected").addEventListener("click",deleteSelected);
    return;
  }
  if(!device){
    el.innerHTML='<div class="empty-state"><span>⌁</span><strong>Nothing selected yet</strong><p>Click any device on the canvas to inspect and edit its settings.</p></div>';
    return;
  }
  const glyph=device.type==="host"?"▣":device.type==="switch"?"≡":"◎";
  let form=field("Device name","name",device.name,'maxlength="48"');
  if(device.type==="host"){
    form+=field("IPv4 address","ip",device.ip)+field("Subnet mask or /prefix","mask",device.mask)+
      field("Default gateway","gateway",device.gateway)+field("VLAN ID (1–4094)","vlan",device.vlan??1)+
      '<button type="button" class="small-button dhcp-request" id="requestDhcp">Request DHCP lease</button>'+
      '<div class="inspector-note">'+(device.dhcp?"Address assigned by simulated DHCP.":"Static IPv4 configuration.")+'</div>';
  } else if(device.type==="switch"){
    form+=field("Access VLAN ID (1–4094)","vlan",device.vlan??1)+
      '<div class="inspector-note">This switch model represents one access VLAN per switch. Trunk links and per-port VLAN tables are not modelled.</div>';
  } else if(device.type==="router"){
    form+=device.ifaces.map((iface,i)=>'<div class="iface-heading">INTERFACE '+(i+1)+'</div>'+
      field("IPv4 address","ifaces."+i+".ip",iface.ip)+field("Subnet mask or /prefix","ifaces."+i+".mask",iface.mask)+
      field("VLAN ID (1–4094)","ifaces."+i+".vlan",iface.vlan??1)+
      field("DHCP pool start","ifaces."+i+".dhcp.start",iface.dhcp?.start||"")+
      field("DHCP pool end","ifaces."+i+".dhcp.end",iface.dhcp?.end||"")+
      (device.ifaces.length>2?'<button type="button" class="ghost-button" data-remove-iface="'+i+'">Remove interface</button>':'')).join("")+
      (device.ifaces.length<8?'<button type="button" class="small-button" data-add-iface="true">+ Add router interface</button>':'');
  } else {
    form+='<div class="inspector-note">A switch connects devices in the same layer-2 segment. This simplified model does not include VLANs or MAC tables.</div>';
  }
  el.innerHTML='<div class="inspector-title"><span class="inspector-icon '+device.type+'">'+glyph+'</span><div><strong>'+esc(device.name)+'</strong><small>'+esc(device.type)+" · "+esc(device.id)+'</small></div></div>'+
    '<form id="deviceForm">'+form+'</form>'+
    '<div class="inspector-actions"><span class="inspector-tag">AUTO-SAVED</span><button class="remove-btn" id="removeSelected">Remove device</button></div>';
  $("deviceForm").addEventListener("change",onDeviceEdit);
  $("deviceForm").addEventListener("click",event=>{
    if(event.target.closest("#requestDhcp")){
      const result=simulateDHCP(lab,device.id);
      if(!result.ok){trace=result;renderTrace();flash(result.reason);return;}
      device.ip=result.address;device.mask=result.mask;device.gateway=result.gateway;device.dhcp=true;
      clearRun();trace=result;lab.preset="custom";freshRender();
      flash("DHCP lease assigned: "+result.address);
      return;
    }
    if(event.target.closest("[data-add-iface]")){
      if(device.ifaces.length>=8)return;
      const n=device.ifaces.length,base="172.16."+n;
      device.ifaces.push({ip:base+".1",mask:"255.255.255.0",dhcp:{enabled:true,start:base+".100",end:base+".150"}});
      lab.preset="custom";freshRender();flash("Router interface added.");return;
    }
    const remove=event.target.closest("[data-remove-iface]");
    if(remove && device.ifaces.length>2){
      device.ifaces.splice(Number(remove.dataset.removeIface),1);
      lab.preset="custom";freshRender();flash("Router interface removed.");
    }
  });
  $("deviceForm").addEventListener("submit",e=>e.preventDefault());
  $("removeSelected").addEventListener("click",deleteSelected);
}
function onDeviceEdit(event){
  const d=getDevice(selected),input=event.target;
  if(!d||!input?.name)return;
  const path=input.name.split(".");
  if(path[0]==="ifaces" && d.type==="router"){
    const i=Number(path[1]);
    if(Number.isInteger(i)&&i>=0&&i<d.ifaces.length&&["ip","mask"].includes(path[2]))d.ifaces[i][path[2]]=input.value.trim().slice(0,20);
    else if(Number.isInteger(i)&&i>=0&&i<d.ifaces.length&&path[2]==="vlan")d.ifaces[i].vlan=Number(input.value);
    else if(Number.isInteger(i)&&i>=0&&i<d.ifaces.length&&path[2]==="dhcp"&&["start","end"].includes(path[3])){
      d.ifaces[i].dhcp=d.ifaces[i].dhcp||{enabled:true,start:"",end:""};
      d.ifaces[i].dhcp[path[3]]=input.value.trim().slice(0,20);
    }
  }else if(path[0]==="vlan"){
    d.vlan=Number(input.value);
  }else if(["name","ip","mask","gateway"].includes(path[0])){
    if(path[0]==="name")d.name=input.value.trim().slice(0,48)||d.type;
    else if(d.type==="host")d[path[0]]=input.value.trim().slice(0,20);
  }
  lab.preset="custom";
  clearRun();
  freshRender();
  flash("Configuration updated.");
}
function renderSubnet(){
  const d=getDevice(selected),hint=$("subnetHint"),result=$("subnetResult");
  if(!d||d.type!=="host"){
    hint.textContent="Select a computer to decode its address.";
    result.innerHTML="";
    return;
  }
  const net=subnet(d.ip,d.mask);
  if(!net){hint.textContent="This address needs attention.";result.innerHTML='<p class="subnet-error">Enter a valid IPv4 address and a contiguous subnet mask (or /prefix).</p>';return;}
  hint.textContent=d.ip+" belongs to "+net.cidr;
  const rows=[
    ["Network",net.network],["Subnet mask",net.mask+" (/"+net.prefix+")"],
    ["Broadcast",net.broadcast],["Host range",net.first+" – "+net.last],
    ["Usable addresses",net.usable.toLocaleString()]
  ];
  result.innerHTML=rows.map(([k,v])=>'<div class="subnet-row"><span>'+esc(k)+'</span><strong>'+esc(v)+'</strong></div>').join("");
}
function renderTrace(){
  const el=$("traceContent");
  if(!trace){
    el.innerHTML='<div class="empty-state trace-empty"><span>↝</span><strong>Ready when you are.</strong><p>Run a ping to watch your network come to life, one hop at a time.</p></div>';
    return;
  }
  const protocolLabel=trace.protocol==="DHCP"?"Simulated DHCP DORA exchange":trace.protocol==="ICMP"?"Simulated ICMP echo":"Check the diagnostic trace below";
  el.innerHTML='<div class="trace-overview '+(trace.ok?"":"fail")+'"><span class="trace-symbol">'+(trace.ok?"✓":"!")+'</span><div><strong>'+esc(trace.summary)+'</strong><small>'+esc(trace.ok?protocolLabel:"Check the diagnostic trace below")+'</small></div></div>'+
    '<ol class="trace-list">'+trace.steps.map((s,i)=>'<li class="'+(s.kind==="fail"?"trace-fail":"")+'"><span class="trace-index">'+String(i+1).padStart(2,"0")+'</span><div><strong>'+esc(s.title)+'</strong><p>'+esc(s.detail)+'</p></div></li>').join("")+'</ol>';
}
function selectNode(id){
  if(connectMode){
    if(!connectFrom){connectFrom=id;render();return;}
    if(connectFrom===id){flash("Choose a different device.");return;}
    const exists=lab.links.some(l=>edgeKey(l.a,l.b)===edgeKey(connectFrom,id));
    if(exists)flash("Those devices are already linked.");
    else if(lab.links.length>=65)flash("Maximum of 65 links reached.");
    else{lab.links.push({a:connectFrom,b:id});lab.preset="custom";clearRun();persist();flash("Devices connected.");}
    connectMode=false;connectFrom=null;selected=id;selectedLink=null;render();return;
  }
  selected=id;selectedLink=null;render();
}
function selectLink(index){
  if(connectMode)return;
  selectedLink=index;selected=null;render();
}
function toggleConnect(){
  connectMode=!connectMode;connectFrom=null;selectedLink=null;
  clearRun();render();
}
function deleteSelected(){
  if(selected){
    lab.devices=lab.devices.filter(d=>d.id!==selected);
    lab.links=lab.links.filter(l=>l.a!==selected&&l.b!==selected);
    selected=null;
  }else if(selectedLink!==null){
    lab.links.splice(selectedLink,1);selectedLink=null;
  }else return;
  lab.preset="custom";
  clearRun();freshRender();
  flash("Removed from the lab.");
}
function addDevice(type){
  if(lab.devices.length>=35){flash("This teaching lab supports up to 35 devices.");return;}
  let id;
  do{id="d"+Math.random().toString(36).slice(2,9);}while(getDevice(id));
  const count=lab.devices.length;
  const base={id,type,name:type==="host"?"New computer":type==="switch"?"New switch":"New router",
    x:clamp(265+(count%4)*95,75,920),y:clamp(160+(count%3)*103,65,470)};
  if(type==="host")Object.assign(base,{ip:"192.168.10."+(40+count),mask:"255.255.255.0",gateway:"",dhcp:false,vlan:1});
  if(type==="switch")base.vlan=1;
  if(type==="router")base.ifaces=[
    {ip:"192.168.10.1",mask:"255.255.255.0",vlan:1,dhcp:{enabled:true,start:"192.168.10.100",end:"192.168.10.150"}},
    {ip:"10.0.20.1",mask:"255.255.255.0",vlan:1,dhcp:{enabled:true,start:"10.0.20.100",end:"10.0.20.150"}}
  ];
  lab.devices.push(base);
  lab.preset="custom";selected=id;selectedLink=null;connectMode=false;connectFrom=null;
  clearRun();freshRender();flash("Device added. Configure it in the inspector.");
}
function svgCoords(event){
  const svg=$("network"),pt=svg.createSVGPoint();
  pt.x=event.clientX;pt.y=event.clientY;
  const mat=svg.getScreenCTM();
  return mat?pt.matrixTransform(mat.inverse()):{x:0,y:0};
}
function pointerDown(event){
  if(event.button!==0)return;
  const g=event.target.closest("[data-node]");
  if(!g)return;
  const node=getDevice(g.dataset.node);
  if(!node)return;
  const p=svgCoords(event);
  drag={id:node.id,startX:p.x,startY:p.y,deviceX:node.x,deviceY:node.y,moved:false};
  $("network").setPointerCapture?.(event.pointerId);
}
function pointerMove(event){
  if(!drag)return;
  const p=svgCoords(event),dx=p.x-drag.startX,dy=p.y-drag.startY;
  if(Math.hypot(dx,dy)>7)drag.moved=true;
  if(drag.moved&&!connectMode){
    const node=getDevice(drag.id);
    if(!node)return;
    node.x=Math.round(clamp(drag.deviceX+dx,75,920));
    node.y=Math.round(clamp(drag.deviceY+dy,65,470));
    const group=Array.from($("networkNodes").children).find(n=>n.dataset.node===drag.id);
    if(group)group.setAttribute("transform","translate("+node.x+" "+node.y+")");
    // Keep connected edges attached to the moving device.
    $("networkLinks").querySelectorAll(".link-group").forEach((g,i)=>{
      const l=lab.links[i];if(!l||l.a!==node.id&&l.b!==node.id)return;
      const a=getDevice(l.a),b=getDevice(l.b);
      g.querySelectorAll("line").forEach(line=>{
        line.setAttribute("x1",a.x);line.setAttribute("y1",a.y);
        line.setAttribute("x2",b.x);line.setAttribute("y2",b.y);
      });
    });
  }
}
function pointerUp(event){
  if(!drag)return;
  const state=drag;drag=null;
  if(state.moved&&!connectMode){lab.preset="custom";clearRun();freshRender();}
  else selectNode(state.id);
}
async function sleep(ms){return new Promise(resolve=>setTimeout(resolve,ms));}
async function animatePacket(path,token){
  if(!path.length)return;
  const layer=$("packetLayer");
  layer.innerHTML='<circle class="packet-ring" r="18" cx="0" cy="0"/><circle class="packet-dot" r="10" cx="0" cy="0"/>';
  const ring=layer.firstElementChild,dot=layer.lastElementChild;
  const move=(x,y)=>{dot.setAttribute("cx",x);dot.setAttribute("cy",y);ring.setAttribute("cx",x);ring.setAttribute("cy",y);};
  const first=getDevice(path[0]);if(!first)return;move(first.x,first.y);
  for(let i=1;i<path.length;i++){
    if(token!==runToken)break;
    const a=getDevice(path[i-1]),b=getDevice(path[i]);if(!a||!b)break;
    if(prefersStill){move(b.x,b.y);continue;}
    await new Promise(resolve=>{
      const started=performance.now(),duration=490;
      function frame(now){
        if(token!==runToken){resolve();return;}
        const t=clamp((now-started)/duration,0,1);
        const eased=t*t*(3-2*t);
        move(a.x+(b.x-a.x)*eased,a.y+(b.y-a.y)*eased);
        if(t<1)requestAnimationFrame(frame);else resolve();
      }
      requestAnimationFrame(frame);
    });
    if(!prefersStill)await sleep(95);
  }
  if(token===runToken){await sleep(prefersStill?0:650);layer.replaceChildren();}
}
async function runPing(){
  if(lab.from===lab.to||hostDevices().length<2){flash("Choose two different computers.");return;}
  clearRun();
  const token=runToken;
  const result=simulatePing(lab,lab.from,lab.to);
  trace=result;activePath=result.path;
  badNode=result.ok?null:lab.from;
  render();
  $("pingBtn").disabled=true;
  $("pingBtnText").textContent="Travelling…";
  await animatePacket(result.path,token);
  if(token===runToken){
    $("pingBtn").disabled=false;
    $("pingBtnText").textContent="Run simulation";
    flash(result.ok?"Packet delivered. Well done!":"Packet could not arrive. Check the trace.");
  }
}
function switchPreset(key){
  if(!Object.hasOwn(LAB_NAMES,key))return;
  if(lab.preset==="custom"&&!window.confirm("Load the example? This replaces the current layout. Export it first if you want to keep it."))return;
  lab=createPreset(key);
  selected=null;selectedLink=null;connectMode=false;connectFrom=null;
  clearRun();freshRender();
  flash(key==="broken"?"Challenge: repair the Studio PC default gateway.":"Example lab loaded.");
}
function resetLab(){
  const key=Object.hasOwn(LAB_NAMES,lab.preset)?lab.preset:"lan";
  if(!window.confirm("Reset this lab to the original "+LAB_NAMES[key]+" example?"))return;
  switchPresetForce(key);
}
function switchPresetForce(key){
  lab=createPreset(key);selected=null;selectedLink=null;connectMode=false;connectFrom=null;
  clearRun();freshRender();flash("Lab reset.");
}
function exportLab(){
  const body=JSON.stringify({format:"hop-lab",version:1,exportedAt:new Date().toISOString(),lab:validateLab(lab)},null,2);
  const blob=new Blob([body],{type:"application/json"}),url=URL.createObjectURL(blob),a=document.createElement("a");
  const filename="hop-network-"+new Date().toISOString().slice(0,10)+".json";
  a.href=url;a.download=filename;document.body.append(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1500);
  flash("Lab exported as JSON.");
}
async function importLab(event){
  const file=event.target.files?.[0];
  event.target.value="";
  if(!file)return;
  if(file.size>250000){flash("That file is too large (250 KB max).");return;}
  try{
    const data=JSON.parse(await file.text());
    if(data.format!=="hop-lab"||data.version!==1)throw new Error("Not a HOP v1 backup.");
    const candidate=validateLab(data.lab);
    if(!window.confirm("Import this lab and replace your current layout?"))return;
    lab=candidate;selected=null;selectedLink=null;connectMode=false;connectFrom=null;
    clearRun();freshRender();flash("Backup imported successfully.");
  }catch(e){flash("Import rejected: "+e.message);}
}
function bind(){
  $("presets").addEventListener("click",e=>{const b=e.target.closest("[data-preset]");if(b)switchPreset(b.dataset.preset);});
  $("addHost").addEventListener("click",()=>addDevice("host"));
  $("addSwitch").addEventListener("click",()=>addDevice("switch"));
  $("addRouter").addEventListener("click",()=>addDevice("router"));
  $("connectBtn").addEventListener("click",toggleConnect);
  $("resetBtn").addEventListener("click",resetLab);
  $("pingBtn").addEventListener("click",runPing);
  $("fromSelect").addEventListener("change",e=>{lab.from=e.target.value;clearRun();freshRender();});
  $("toSelect").addEventListener("change",e=>{lab.to=e.target.value;clearRun();freshRender();});
  $("clearTrace").addEventListener("click",()=>{clearRun();render();});
  $("network").addEventListener("pointerdown",pointerDown);
  $("network").addEventListener("pointermove",pointerMove);
  $("network").addEventListener("pointerup",pointerUp);
  $("network").addEventListener("pointercancel",()=>{drag=null;renderNetwork();});
  $("network").addEventListener("click",e=>{
    const link=e.target.closest("[data-link-index]");
    if(link)selectLink(Number(link.dataset.linkIndex));
    else if(e.target.closest("#network") && !e.target.closest("[data-node]") && !drag && !connectMode) {
      // leave the current selection available for editing
    }
  });
  $("network").addEventListener("keydown",e=>{
    const node=e.target.closest("[data-node]"),link=e.target.closest("[data-link-index]");
    if(e.key==="Enter"||e.key===" "){
      if(node){e.preventDefault();selectNode(node.dataset.node);}
      else if(link){e.preventDefault();selectLink(Number(link.dataset.linkIndex));}
    }
  });
  document.addEventListener("keydown",e=>{
    if(e.target.matches("input,textarea,select")||$("aboutDialog").open)return;
    if(e.key==="Escape"){connectMode=false;connectFrom=null;selected=null;selectedLink=null;render();}
    else if(e.key==="Delete"||e.key==="Backspace"){if(selected||selectedLink!==null){e.preventDefault();deleteSelected();}}
    else if(e.key.toLowerCase()==="p"&&!e.ctrlKey&&!e.metaKey)runPing();
  });
  $("aboutBtn").addEventListener("click",()=>$("aboutDialog").showModal());
  $("exportBtn").addEventListener("click",exportLab);
  $("importBtn").addEventListener("click",()=>$("importFile").click());
  $("importFile").addEventListener("change",importLab);
}
bind();render();
if("serviceWorker" in navigator && (location.protocol==="https:"||location.hostname==="localhost"||location.hostname==="127.0.0.1")){
  window.addEventListener("load",()=>navigator.serviceWorker.register("./sw.js").catch(e=>console.warn("Offline shell unavailable",e)));
}
