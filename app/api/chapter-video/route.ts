import {randomUUID} from 'node:crypto';
import {PutObjectCommand,HeadObjectCommand,GetObjectCommand,CopyObjectCommand,DeleteObjectCommand} from '@aws-sdk/client-s3';
import {getSignedUrl} from '@aws-sdk/s3-request-presigner';
import {z} from 'zod';
import {db} from '@/lib/db';
import {currentUser} from '@/lib/access';
import {canTeach} from '@/lib/campus-access';
import {storage,storageBucket} from '@/lib/storage';
export async function POST(request:Request){
 const user=await currentUser();if(!user)return Response.json({error:'Connexion requise.'},{status:401});if(request.headers.get('origin')!==new URL(request.url).origin)return Response.json({error:'Origine invalide.'},{status:403});
 const schema=z.discriminatedUnion('op',[z.object({op:z.literal('start'),chapterId:z.uuid(),filename:z.string().min(1).max(180),size:z.number().int().min(1).max(524288000)}),z.object({op:z.literal('finish'),id:z.uuid()})]);
 try{const p=schema.safeParse(await request.json());if(!p.success)return Response.json({error:'Vidéo MP4 de 500 Mo maximum.'},{status:400});const d=p.data;
 if(d.op==='start'){const ch=(await db.query('SELECT subject_id FROM university.course_chapters WHERE id=$1',[d.chapterId])).rows[0];if(!ch||!await canTeach(user.id,ch.subject_id))return Response.json({error:'Accès refusé.'},{status:403});if(!/\.mp4$/i.test(d.filename))return Response.json({error:'Format MP4 obligatoire.'},{status:400});const n=Number((await db.query("SELECT count(*) AS n FROM university.chapter_videos WHERE owner_id=$1 AND created_at>now()-interval '1 day'",[user.id])).rows[0].n);if(n>=10)return Response.json({error:'Limite de 10 dépôts par jour.'},{status:429});const id=randomUUID(),key='chapter-videos/'+id+'.mp4';await db.query('INSERT INTO university.chapter_videos(id,chapter_id,owner_id,filename,size_bytes,object_key) VALUES($1,$2,$3,$4,$5,$6)',[id,d.chapterId,user.id,d.filename,d.size,key]);const url=await getSignedUrl(storage,new PutObjectCommand({Bucket:storageBucket,Key:'staging/'+key,ContentType:'video/mp4',ContentLength:d.size}),{expiresIn:1800});return Response.json({id,url});}
 const v=(await db.query('SELECT v.*,ch.subject_id FROM university.chapter_videos v JOIN university.course_chapters ch ON ch.id=v.chapter_id WHERE v.id=$1 AND v.owner_id=$2',[d.id,user.id])).rows[0];if(!v||!await canTeach(user.id,v.subject_id))return Response.json({error:'Accès refusé.'},{status:403});if(v.status==='ready')return Response.json({id:v.id});
 const stage='staging/'+v.object_key,head=await storage.send(new HeadObjectCommand({Bucket:storageBucket,Key:stage}));if(head.ContentLength!==Number(v.size_bytes)||head.ContentType!=='video/mp4')throw Error('Taille ou format invalide.');
 const start=await storage.send(new GetObjectCommand({Bucket:storageBucket,Key:stage,Range:'bytes=0-31',IfMatch:head.ETag}));const bytes=Buffer.from(await start.Body!.transformToByteArray());if(bytes.subarray(4,8).toString()!=='ftyp')throw Error('Fichier MP4 invalide.');
 await storage.send(new CopyObjectCommand({Bucket:storageBucket,Key:v.object_key,CopySource:storageBucket+'/'+stage,CopySourceIfMatch:head.ETag,MetadataDirective:'REPLACE',ContentType:'video/mp4',ContentDisposition:'inline',CacheControl:'private, no-store'}));
 await db.query("UPDATE university.chapter_videos SET status='ready' WHERE id=$1 AND status='pending'",[v.id]);await storage.send(new DeleteObjectCommand({Bucket:storageBucket,Key:stage}));return Response.json({id:v.id});
 }catch(e){return Response.json({error:'Dépôt vidéo impossible. Vérifiez le format et la configuration du stockage privé.'},{status:400});}
}
