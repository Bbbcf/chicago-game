import jwt from "jsonwebtoken";
export function jwtSecret(){
  const s=process.env.JWT_SECRET;
  if(!s || s.length<32) throw new Error("JWT_SECRET must contain at least 32 characters");
  return s;
}
export function signUser(user:{id:string,email:string}){return jwt.sign({sub:user.id,email:user.email},jwtSecret(),{expiresIn:"7d"});}
