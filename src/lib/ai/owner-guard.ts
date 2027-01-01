import { NextResponse } from "next/server";
import { requireOwner } from "@/lib/identity/authorization";
/** First AI release is read-only. Set AI_READ_ONLY=false only after a separate mutation review. */
export const aiReadOnly=()=>process.env.AI_READ_ONLY!=="false";
export const aiConsolidationEnabled=()=>process.env.AI_CONSOLIDATION_ENABLED!=="false";
export function auditAi(event:string,actor:{organizationId?:string|null;profileId?:string|null}|undefined,route:string){console.info(JSON.stringify({event,route,organizationId:actor?.organizationId??null,profileId:actor?.profileId??null,readOnly:aiReadOnly(),at:new Date().toISOString()}));}
export async function requireAiOwner(request:Request,route:string,mutation=false){
 if(!aiConsolidationEnabled()) return {response:NextResponse.json({ok:false,error:"AI is temporarily disabled"},{status:503})};
 const auth=await requireOwner(request);
 if(!auth.allowed||!auth.actor?.organizationId) return {response:NextResponse.json({ok:false,error:auth.reason??"Owner access required"},{status:403})};
 auditAi(mutation?"ai_mutation_attempt":"ai_read",auth.actor,route);
 if(mutation&&aiReadOnly()) return {response:NextResponse.json({ok:false,error:"AI is read-only in this release; no changes were made"},{status:403})};
 return {actor:auth.actor};
}
