import http from "node:http";
import jwt from "jsonwebtoken";
import {WebSocketServer,WebSocket} from "ws";
import {Redis} from "@upstash/redis";
import {jwtSecret} from "./_lib/auth.js";

// Vercel WebSocket Functions are time-limited. Clients must reconnect and re-authenticate.
const server=http.createServer();
const wss=new WebSocketServer({server});
const redis=()=>Redis.fromEnv();
type Player={name:string,x:number,z:number,yaw:number};
type Peer={ws:WebSocket,id:string,name:string};
const peers=new Map<string,Peer>();
let subscriberStarted=false;
let subscriberAbort:AbortController|undefined;
const ROOM="csl:city";
function send(ws:WebSocket,data:any){if(ws.readyState===WebSocket.OPEN)ws.send(JSON.stringify(data));}
function broadcast(data:any,except?:WebSocket){for(const p of peers.values())if(p.ws!==except)send(p.ws,data);}
async function publish(data:any){await redis().publish(`${ROOM}:events`,JSON.stringify(data));}
function startSubscriber(){
 if(subscriberStarted)return;subscriberStarted=true;
 const url=process.env.UPSTASH_REDIS_REST_URL,token=process.env.UPSTASH_REDIS_REST_TOKEN;
 if(!url||!token){subscriberStarted=false;throw new Error("Upstash Redis is not configured");}
 subscriberAbort=new AbortController();
 void (async()=>{
  try{const response=await fetch(`${url}/subscribe/${encodeURIComponent(`${ROOM}:events`)}`,{headers:{Authorization:`Bearer ${token}`,Accept:"text/event-stream"},signal:subscriberAbort!.signal});
   if(!response.ok||!response.body)throw new Error(`Redis subscriber failed: ${response.status}`);
   const reader=response.body.getReader();const decoder=new TextDecoder();let buffer="";
   while(true){const {done,value}=await reader.read();if(done)break;buffer+=decoder.decode(value,{stream:true});const lines=buffer.split("\n");buffer=lines.pop()||"";
    for(const line of lines){if(!line.startsWith("data: "))continue;const raw=line.slice(6).trim();if(!raw.startsWith("message,"))continue;const payload=raw.slice(raw.indexOf(",",8)+1);try{const event=JSON.parse(payload);broadcast(event);}catch{}}
   }
  }catch(e){console.error("Redis subscription ended",e);subscriberStarted=false;}
 })();
}
wss.on("connection",(ws)=>{let peer:Peer|undefined;let alive=true;
 ws.on("pong",()=>{alive=true;});
 ws.on("message",async(raw)=>{try{const msg=JSON.parse(raw.toString());
 if(msg.type==="auth"){if(peer)return;const claims=jwt.verify(String(msg.token||""),jwtSecret()) as any;const id=String(claims.sub||"");if(!id)throw new Error("Invalid account token");
 const name=String(msg.name||"Newcomer").replace(/[<>]/g,"").slice(0,18)||"Newcomer";const count=await redis().hlen(`${ROOM}:players`);if(count>=20)throw new Error("The city is full (20/20)");
 peer={ws,id,name};peers.set(id,peer);startSubscriber();
 const rawPlayers=await redis().hgetall<Record<string,string>>(`${ROOM}:players`);const players:Record<string,Player>={};for(const [pid,value] of Object.entries(rawPlayers||{})){try{players[pid]=typeof value==="string"?JSON.parse(value):value as any;}catch{}}
 const initial:Player={name,x:0,z:0,yaw:0};await redis().hset(`${ROOM}:players`,{[id]:JSON.stringify(initial)});players[id]=initial;send(ws,{type:"welcome",id,players});await publish({type:"snapshot",id,players:{[id]:initial}});await publish({type:"system",text:`${name} joined the city.`});return;}
 if(!peer)throw new Error("Authenticate first");
 if(msg.type==="move"){const x=Number(msg.x),z=Number(msg.z),yaw=Number(msg.yaw);if(![x,z,yaw].every(Number.isFinite))return;const player:Player={name:peer.name,x:Math.max(-98,Math.min(98,x)),z:Math.max(-98,Math.min(98,z)),yaw};await redis().hset(`${ROOM}:players`,{[peer.id]:JSON.stringify(player)});await publish({type:"snapshot",id:peer.id,players:{[peer.id]:player}});}
 if(msg.type==="chat"){const text=String(msg.text||"").trim().slice(0,180);if(text)await publish({type:"chat",name:peer.name,text});}
 }catch(e:any){send(ws,{type:"error",message:e?.message||"Invalid message"});if(!peer)ws.close(1008,"Authentication failed");}});
 ws.on("close",async()=>{if(peer){peers.delete(peer.id);try{await redis().hdel(`${ROOM}:players`,peer.id);await publish({type:"player-left",id:peer.id});await publish({type:"system",text:`${peer.name} left the city.`});}catch(e){console.error(e);}}});
 });
// Heartbeat prevents idle peers from lingering on a live function instance.
const heartbeat=setInterval(()=>{for(const p of peers.values()){if(!p.ws.ping)continue;p.ws.ping();}},25000);
server.on("close",()=>{clearInterval(heartbeat);subscriberAbort?.abort();});
export default server;
