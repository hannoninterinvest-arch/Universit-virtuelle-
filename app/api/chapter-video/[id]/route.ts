import {GetObjectCommand} from '@aws-sdk/client-s3';
import {getSignedUrl} from '@aws-sdk/s3-request-presigner';
import {currentUser} from '@/lib/access';
import {canTeach,isMember} from '@/lib/campus-access';
import {db} from '@/lib/db';
import {storage,storageBucket} from '@/lib/storage';
export async function GET(_request:Request,{params}:{params:Promise<{id:string}>}){
 const user=await currentUser(),{id}=await params;if(!user||! /^[0-9a-f-]{36}$/i.test(id))return new Response('Introuvable',{status:404});
 const v=(await db.query("SELECT v.object_key,ch.subject_id,ch.published AS chapter_published,EXISTS(SELECT 1 FROM university.chapter_items i WHERE i.video_id=v.id AND i.chapter_id=ch.id AND i.published) AS item_published FROM university.chapter_videos v JOIN university.course_chapters ch ON ch.id=v.chapter_id WHERE v.id=$1 AND v.status='ready'",[id])).rows[0];
 if(!v||!(await canTeach(user.id,v.subject_id)||v.chapter_published&&v.item_published&&await isMember(user.id,v.subject_id)))return new Response('Introuvable',{status:404});
 const url=await getSignedUrl(storage,new GetObjectCommand({Bucket:storageBucket,Key:v.object_key,ResponseContentDisposition:'inline',ResponseContentType:'video/mp4',ResponseCacheControl:'private, no-store'}),{expiresIn:600});return new Response(null,{status:302,headers:{Location:url,'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer'}});
}
