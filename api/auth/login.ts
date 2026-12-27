import type { VercelRequest,VercelResponse } from "@vercel/node";
import bcrypt from "bcryptjs";
import {sqlClient} from "../_lib/db.js";
import {signUser} from "../_lib/auth.js";
export default async function handler(req:VercelRequest,res:VercelResponse){
 if(req.method!=="POST") return res.status(405).json({error:"Method not allowed"});
 try{const email=String(req.body?.email??"").trim().toLowerCase();const password=String(req.body?.password??"");const sql=sqlClient();
 const rows=await sql`SELECT id,email,password_hash FROM users WHERE email=${email} LIMIT 1`;const row=rows[0] as any;
 if(!row||!(await bcrypt.compare(password,row.password_hash)))return res.status(401).json({error:"Incorrect email or password."});
 const user={id:row.id,email:row.email};return res.status(200).json({token:signUser(user),user});
 }catch(e){console.error(e);return res.status(500).json({error:"Could not log in."});}
}
