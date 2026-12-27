import * as pc from "playcanvas";
import "./style.css";

const API = import.meta.env.VITE_API_URL ?? "";
const WS = import.meta.env.VITE_WS_URL ?? `${location.protocol === "https:" ? "wss:" : "ws:"}//${location.host}/api/ws`;
const $ = (id: string) => document.getElementById(id)!;
let token = "";
let socket: WebSocket | null = null;
let playerId = "";
let reconnectTimer: number | undefined;
let reconnectDelay = 1000;
let shouldReconnect = true;
let characterName = "Newcomer";
let latestPosition = { x: 0, z: 0, yaw: 0 };
let isFirstPerson = false;
let player: pc.Entity;
let yaw = 0;
let pitch = -0.18;
let moveX = 0, moveZ = 0;
let mobileX = 0, mobileZ = 0;
let dragging = false, lastX = 0, lastY = 0;
const remote = new Map<string, pc.Entity>();

async function auth(mode: "login" | "register") {
  const email = ($("email") as HTMLInputElement).value.trim();
  const password = ($("password") as HTMLInputElement).value;
  const name = ($("playerName") as HTMLInputElement).value.trim() || "Newcomer";
  $("authMessage").textContent = "Connecting…";
  try {
    const response = await fetch(`${API}/api/auth/${mode}`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password })
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error ?? "Authentication failed.");
    token = data.token;
    localStorage.setItem("csl_token", token);
    await enterCity(name);
  } catch (e: any) {
    $("authMessage").textContent = e.message ?? "Connection failed.";
  }
}
$("login").addEventListener("click", () => auth("login"));
$("register").addEventListener("click", () => auth("register"));

async function enterCity(name: string) {
  $("auth").classList.add("hidden");
  $("game").setAttribute("style", "display:block");
  $("hud").classList.remove("hidden");
  const canvas = $("game") as HTMLCanvasElement;
  const app = new pc.Application(canvas, {
    mouse: new pc.Mouse(canvas),
    keyboard: new pc.Keyboard(window),
    graphicsDeviceOptions: { antialias: true, alpha: false, powerPreference: "high-performance" }
  });
  (canvas as any).__pcApp = app;
  app.setCanvasFillMode(pc.FILLMODE_FILL_WINDOW);
  app.setCanvasResolution(pc.RESOLUTION_AUTO);
  window.addEventListener("resize", () => app.resizeCanvas());
  app.scene.ambientLight = new pc.Color(0.62, 0.65, 0.72);
  app.scene.exposure = 1.15;

  const camera = new pc.Entity("Camera");
  camera.addComponent("camera", { clearColor: new pc.Color(0.48, 0.68, 0.82), fov: 70, nearClip: 0.1, farClip: 350 });
  app.root.addChild(camera);

  const light = new pc.Entity("Directional Light");
  light.addComponent("light", { type: "directional", color: new pc.Color(1, .94, .82), intensity: 1.8 });
  light.setEulerAngles(45, 35, 0); app.root.addChild(light);

  const mat = (color: string) => { const m = new pc.StandardMaterial(); m.diffuse = new pc.Color().fromString(color); m.update(); return m; };
  const groundMat = mat("#687b65"), roadMat = mat("#343a43"), sidewalkMat = mat("#96999a");
  const buildingMats = ["#9a7665","#b4a18a","#687d89","#8b8c78","#6d687b"].map(mat);
  function box(name: string, x:number,y:number,z:number,sx:number,sy:number,sz:number, material:pc.StandardMaterial) {
    const e = new pc.Entity(name); e.addComponent("render",{type:"box"}); e.setLocalScale(sx,sy,sz); e.setPosition(x,y,z);
    (e.render as any).material = material; app.root.addChild(e); return e;
  }
  box("Ground",0,-.35,0,210,.5,210,groundMat);
  box("Main road",0,-.08,0,15,.12,200,roadMat);
  box("Cross road",0,-.07,0,200,.13,13,roadMat);
  // Simple low-poly blockout city: repeatable blocks with varied heights and muted palettes.
  for(let ix=-4;ix<=4;ix++) for(let iz=-4;iz<=4;iz++){
    if(Math.abs(ix)<=1 || Math.abs(iz)<=1) continue;
    const x=ix*21, z=iz*21, h=5+((Math.abs(ix*7+iz*11)%8)*1.6);
    box(`Building ${ix}-${iz}`,x,h/2,z,10,h,10,buildingMats[Math.abs(ix+iz)%buildingMats.length]);
    box("Roof detail",x,h+.35,z,3,.7,3,mat("#4b5159"));
  }
  // A few street props and lights.
  for(let i=-4;i<=4;i++){
    box("Street lamp",9,2,i*18,.18,4,.18,mat("#34383d"));
    box("Lamp head",9,4.1,i*18,.8,.18,.35,mat("#e7d8a0"));
  }

  const playerMat = mat("#d95043");
  player = new pc.Entity("You"); player.addComponent("render",{type:"capsule"}); player.setLocalScale(.8,1.7,.8);
  (player.render as any).material = playerMat; player.setPosition(0,1,4); app.root.addChild(player);
  const head = new pc.Entity("Head"); head.addComponent("render",{type:"sphere"}); head.setLocalScale(.65,.65,.65); head.setPosition(0,1.05,0);
  (head.render as any).material = mat("#d8b08d"); player.addChild(head);

  characterName = name;
  shouldReconnect = true;
  connectGameSocket();

  const keys = new Set<string>();
  window.addEventListener("keydown",(e)=>{keys.add(e.key.toLowerCase()); if(e.key.toLowerCase()==="v") toggleCamera();});
  window.addEventListener("keyup",(e)=>keys.delete(e.key.toLowerCase()));
  canvas.addEventListener("pointerdown",(e)=>{dragging=true;lastX=e.clientX;lastY=e.clientY;canvas.setPointerCapture(e.pointerId);});
  canvas.addEventListener("pointerup",()=>dragging=false);
  canvas.addEventListener("pointermove",(e)=>{
    if(!dragging) return;
    const dx=e.clientX-lastX,dy=e.clientY-lastY;lastX=e.clientX;lastY=e.clientY;
    yaw-=dx*.004;pitch=Math.max(-.9,Math.min(.35,pitch-dy*.003));
  });
  $("cameraButton").addEventListener("click",toggleCamera);
  $("mobileCamera").addEventListener("click",toggleCamera);

  const stick=$("stick"),knob=$("stickKnob");
  stick.addEventListener("pointerdown",(e:any)=>{stick.setPointerCapture(e.pointerId);});
  stick.addEventListener("pointermove",(e:any)=>{
    if(!e.buttons) return;
    const r=stick.getBoundingClientRect(),cx=r.left+r.width/2,cy=r.top+r.height/2;
    const dx=e.clientX-cx,dy=e.clientY-cy,len=Math.max(1,Math.hypot(dx,dy)),scale=Math.min(1,42/len);
    mobileX=dx/42*scale;mobileZ=-dy/42*scale;
    (knob as HTMLElement).style.transform=`translate(${dx*scale}px,${dy*scale}px)`;
  });
  const resetStick=()=>{mobileX=mobileZ=0;(knob as HTMLElement).style.transform="";};
  stick.addEventListener("pointerup",resetStick);stick.addEventListener("pointercancel",resetStick);

  let sendTimer=0;
  app.on("update",(dt:number)=>{
    const forward=(keys.has("w")?1:0)-(keys.has("s")?1:0)+mobileZ;
    const side=(keys.has("d")?1:0)-(keys.has("a")?1:0)+mobileX;
    const speed=(keys.has("shift")?9:5)*dt;
    const fx=-Math.sin(yaw),fz=-Math.cos(yaw),rx=Math.cos(yaw),rz=-Math.sin(yaw);
    const dx=(fx*forward+rx*side)*speed,dz=(fz*forward+rz*side)*speed;
    player.translate(dx,0,dz); player.setPosition(Math.max(-98,Math.min(98,player.getPosition().x)),1,Math.max(-98,Math.min(98,player.getPosition().z)));
    if(Math.abs(dx)+Math.abs(dz)>.0001) player.setEulerAngles(0,Math.atan2(dx,dz)*180/Math.PI,0);
    const pos=player.getPosition();
    if(isFirstPerson){
      camera.setPosition(pos.x,pos.y+1.45,pos.z);
      camera.setEulerAngles(pitch*57.3,yaw*57.3,0);
    } else {
      const dist=6;
      camera.setPosition(pos.x+Math.sin(yaw)*dist,pos.y+2.7,pos.z+Math.cos(yaw)*dist);
      camera.lookAt(pos.x,pos.y+1.0,pos.z);
    }
    latestPosition = { x: pos.x, z: pos.z, yaw };
    if(socket?.readyState === WebSocket.OPEN && (sendTimer+=dt)>.10){
      sendTimer=0; socket.send(JSON.stringify({ type: "move", ...latestPosition }));
    }
  });
  app.start();

  function toggleCamera(){isFirstPerson=!isFirstPerson;$("cameraButton").textContent=isFirstPerson?"CAM: FIRST":"CAM: THIRD";}
}

function connectGameSocket(){
  if(!token || !shouldReconnect) return;
  try {
    socket = new WebSocket(WS);
    socket.addEventListener("open",()=>{
      reconnectDelay = 1000;
      socket?.send(JSON.stringify({type:"auth",token,name:characterName}));
      $("population").textContent = "CONNECTING…";
    });
    socket.addEventListener("message",(event)=>{
      let msg:any; try { msg=JSON.parse(String(event.data)); } catch { return; }
      if(msg.type==="error"){ addChat(`Network: ${msg.message}`); return; }
      if(msg.type==="welcome" || msg.type==="snapshot"){
        if(msg.type==="welcome") playerId=msg.id || playerId;
        const players=msg.players || {};
        $("population").textContent=`CITY ONLINE · ${Object.keys(players).length}/20`;
        for(const [id,p] of Object.entries(players) as [string,any][]) {
          if(id===playerId) continue;
          if(!remote.has(id)){
            const e=new pc.Entity("Other player");e.addComponent("render",{type:"capsule"});e.setLocalScale(.8,1.7,.8);
            const m=new pc.StandardMaterial();m.diffuse=new pc.Color().fromString("#4b9bd8");m.update();(e.render as any).material=m;
            // Add to the active PlayCanvas root through the scene entity hierarchy.
            const canvas=$("game") as HTMLCanvasElement; const app=(canvas as any).__pcApp;
            if(app?.root) app.root.addChild(e); remote.set(id,e);
          }
          const e=remote.get(id); if(e) { e.setPosition(Number(p.x)||0,0.85,Number(p.z)||0); e.setEulerAngles(0,(Number(p.yaw)||0)*180/Math.PI,0); }
        }
        if(msg.type==="welcome") for(const [id,e] of remote) if(!players[id]){e.destroy();remote.delete(id);}
      }
      if(msg.type==="chat") addChat(`${msg.name}: ${msg.text}`);
      if(msg.type==="system") addChat(`• ${msg.text}`);
      if(msg.type==="player-left") { const e=remote.get(msg.id); if(e){e.destroy();remote.delete(msg.id);} }
    });
    socket.addEventListener("close",()=>{
      $("population").textContent="RECONNECTING…";
      if(shouldReconnect){ window.clearTimeout(reconnectTimer); reconnectTimer=window.setTimeout(connectGameSocket,reconnectDelay); reconnectDelay=Math.min(15000,reconnectDelay*2); }
    });
    socket.addEventListener("error",()=>socket?.close());
  } catch(e:any){ addChat(`Network error: ${e.message || "WebSocket unavailable"}`); }
}

window.addEventListener("beforeunload",()=>{ shouldReconnect=false; socket?.close(); });

function addChat(text:string){
  const line=document.createElement("div");line.className="messageLine";line.textContent=text;
  $("chatLog").appendChild(line);$("chatLog").scrollTop=$("chatLog").scrollHeight;
}
$("chatForm").addEventListener("submit",(e)=>{
  e.preventDefault();const input=$("chatInput") as HTMLInputElement;
  const text=input.value.trim();if(text&&socket?.readyState===WebSocket.OPEN)socket.send(JSON.stringify({type:"chat",text}));input.value="";
});
