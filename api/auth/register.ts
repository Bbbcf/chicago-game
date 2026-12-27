import type { VercelRequest,VercelResponse } from "@vercel/node";
import bcrypt from "bcryptjs";
import {sqlClient} from "../_lib/db.js";
import {signUser} from "../_lib/auth.js";
export default async function handler(req:VercelRequest,res:VercelResponse){
 if(req.method!=="POST") return res.status(405).json({error:"Method not allowed"});
 try{const email=String(req.body?.email??"").trim().toLowerCase();const password=String(req.body?.password??"");
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({error:"Enter a valid email address."});
 if(password.length<8||password.length>72) return res.status(400).json({error:"Password must be 8–72 characters."});
 const hash=await bcrypt.hash(password,12);const sql=sqlClient();
 const rows=await sql`INSERT INTO users(email,password_hash) VALUES(${email},${hash}) RETURNING id,email`;const user=rows[0] as {id:string,email:string};
 return res.status(201).json({token:signUser(user),user});
 }catch(e:any){if(e?.code==="23505")return res.status(409).json({error:"An account with this email already exists."});console.error(e);return res.status(500).json({error:"Could not create account."});}
}
