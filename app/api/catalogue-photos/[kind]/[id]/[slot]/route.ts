import {currentUser,isStaff} from '@/lib/access';
import {db} from '@/lib/db';
type Params={params:Promise<{kind:string;id:string;slot:string}>};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
async function target({params}:Params){const {kind,id,slot}=await params;if(!uuid.test(id)||!['1','2'].includes(slot)||!['program','branch'].includes(kind))return null;return {id,slot:Number(slot),column:kind==='program'?'program_id':'branch_id',table:kind==='program'?'programs':'catalogue_branches',kind};}
const error=(message:string,status:number)=>Response.json({error:message},{status});
export async function GET(_request:Request,context:Params){
 const t=await target(context);if(!t)return new Response(null,{status:404});
 const visible=t.kind==='program'?'EXISTS(SELECT 1 FROM university.programs p LEFT JOIN university.catalogue_branches b ON b.id=p.branch_id LEFT JOIN university.catalogue_categories c ON c.id=b.category_id WHERE p.id=$1 AND p.published AND (p.branch_id IS NULL OR (b.active AND c.active)))':'EXISTS(SELECT 1 FROM university.catalogue_branches b JOIN university.catalogue_categories c ON c.id=b.category_id WHERE b.id=$1 AND b.active AND c.active)';
 let row=(await db.query('SELECT mime,content FROM university.catalogue_photos WHERE '+t.column+'=$1 AND slot=$2 AND '+visible,[t.id,t.slot])).rows[0];
 if(!row){const user=await currentUser();if(user&&await isStaff(user.id))row=(await db.query('SELECT mime,content FROM university.catalogue_photos WHERE '+t.column+'=$1 AND slot=$2',[t.id,t.slot])).rows[0];}
 if(!row)return new Response(null,{status:404});
 return new Response(new Uint8Array(row.content),{headers:{'Content-Type':row.mime,'X-Content-Type-Options':'nosniff','Cache-Control':'private, no-store'}});
}
async function mutate(request:Request,context:Params,remove:boolean){
 const t=await target(context);if(!t)return error('Photo introuvable.',404);
 const user=await currentUser();if(!user||!await isStaff(user.id))return error('Accès réservé à l’administration.',403);
 if(request.headers.get('origin')!==new URL(request.url).origin)return error('Origine invalide.',403);
 if(!((await db.query('SELECT 1 FROM university.'+t.table+' WHERE id=$1',[t.id])).rowCount))return error('Élément introuvable.',404);
 if(remove){await db.query('DELETE FROM university.catalogue_photos WHERE '+t.column+'=$1 AND slot=$2',[t.id,t.slot]);return Response.json({ok:true});}
 if(Number(request.headers.get('content-length'))>1700000)return error('1,5 Mo maximum.',413);
 try{const file=(await request.formData()).get('file');if(!(file instanceof File)||!file.size||file.size>1572864)return error('Choisissez une photo de 1,5 Mo maximum.',400);
 const bytes=Buffer.from(await file.arrayBuffer());const mime=bytes[0]===255&&bytes[1]===216&&bytes[2]===255?'image/jpeg':bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))?'image/png':bytes.subarray(0,4).toString()==='RIFF'&&bytes.subarray(8,12).toString()==='WEBP'?'image/webp':null;
 if(!mime)return error('Formats acceptés : JPEG, PNG, WebP.',400);
 await db.query('INSERT INTO university.catalogue_photos('+t.column+',slot,mime,content) VALUES($1,$2,$3,$4) ON CONFLICT('+t.column+',slot) DO UPDATE SET mime=excluded.mime,content=excluded.content,updated_at=now()',[t.id,t.slot,mime,bytes]);return Response.json({ok:true});
 }catch{return error('Le dépôt a échoué.',500);}
}
export async function POST(request:Request,context:Params){return mutate(request,context,false);}
export async function DELETE(request:Request,context:Params){return mutate(request,context,true);}
