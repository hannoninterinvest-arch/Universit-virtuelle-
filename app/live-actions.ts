'use server';
import {z} from 'zod';
import {db} from '@/lib/db';
import {requireUser} from '@/lib/access';
import {canTeach} from '@/lib/campus-access';
import {isSafeLink} from '@/lib/academics';
import {revalidatePath} from 'next/cache';
import {notifyClass} from '@/lib/notifications';
const uid=z.uuid();
const schema=z.discriminatedUnion('op',[
 z.object({op:z.literal('start'),subjectId:uid,title:z.string().trim().min(2).max(180),url:z.string().trim().max(2048).refine(isSafeLink),duration:z.coerce.number().int().min(15).max(360)}),
 z.object({op:z.literal('end'),sessionId:uid}),
 z.object({op:z.literal('confirm'),sessionId:uid,studentId:uid,minutes:z.coerce.number().int().min(0).max(360),note:z.string().trim().min(5).max(500)})
]);
export async function liveAction(input:unknown){
 const user=await requireUser(),p=schema.safeParse(input);if(!p.success)return {ok:false,message:'Vérifiez les champs, le lien HTTPS et la durée.'};const d=p.data,c=await db.connect();
 try{await c.query('BEGIN');let subjectId='';
 if(d.op==='start'){
 subjectId=d.subjectId;if(!await canTeach(user.id,subjectId))throw Error('Accès refusé.');
 const s=(await c.query('SELECT s.class_id FROM university.subjects s JOIN university.academic_classes cl ON cl.id=s.class_id WHERE s.id=$1 AND s.active AND cl.active FOR UPDATE OF s',[subjectId])).rows[0];if(!s)throw Error('Matière indisponible.');
 await c.query('UPDATE university.live_sessions SET ended_at=expires_at WHERE subject_id=$1 AND ended_at IS NULL AND expires_at<=now()',[subjectId]);
 if((await c.query('SELECT 1 FROM university.live_sessions WHERE subject_id=$1 AND ended_at IS NULL',[subjectId])).rowCount)throw Error('Une séance est déjà en cours.');
 const r=(await c.query("INSERT INTO university.live_sessions(subject_id,title,meeting_url,started_by,expires_at) VALUES($1,$2,$3,$4,now()+$5*interval '1 minute') RETURNING id",[subjectId,d.title,d.url,user.id,d.duration])).rows[0];
 await notifyClass(c,s.class_id,'Séance en direct',d.title,'/espace-etudiant/direct/'+r.id);
 }else{
 const l=(await c.query('SELECT l.*,s.class_id FROM university.live_sessions l JOIN university.subjects s ON s.id=l.subject_id WHERE l.id=$1 FOR UPDATE OF l',[d.sessionId])).rows[0];if(!l||!await canTeach(user.id,l.subject_id))throw Error('Accès refusé.');subjectId=l.subject_id;
 if(d.op==='end'){await c.query('UPDATE university.live_sessions SET ended_at=least(now(),expires_at) WHERE id=$1 AND ended_at IS NULL',[l.id]);await c.query('UPDATE university.live_presence SET connected=false,last_leave_at=last_seen_at WHERE session_id=$1 AND connected',[l.id]);}
 else{if(!(await c.query('SELECT 1 FROM university.class_memberships WHERE student_id=$1 AND class_id=$2 AND active',[d.studentId,l.class_id])).rowCount)throw Error('Étudiant non affecté.');
 const limit=Math.ceil((Math.min(Date.now(),new Date(l.ended_at??l.expires_at).getTime())-new Date(l.started_at).getTime())/60000);if(d.minutes>limit)throw Error('Durée supérieure au temps écoulé.');
 await c.query(`INSERT INTO university.live_presence(session_id,student_id,first_join_at,last_seen_at,connected,portal_seconds,joins,external_minutes,external_note,external_verified_by,external_verified_at) VALUES($1,$2,now(),now(),false,0,1,$3,$4,$5,now()) ON CONFLICT(session_id,student_id) DO UPDATE SET external_minutes=excluded.external_minutes,external_note=excluded.external_note,external_verified_by=excluded.external_verified_by,external_verified_at=now()`,[l.id,d.studentId,d.minutes,d.note,user.id]);
 }}
 await c.query('COMMIT');revalidatePath('/');revalidatePath('/espace-etudiant');revalidatePath('/enseignant/matieres/'+subjectId);return {ok:true,message:'Enregistré.'};
 }catch(e){await c.query('ROLLBACK');const m=e instanceof Error?e.message:'';return {ok:false,message:/^(Accès|Matière|Une séance|Étudiant|Durée)/.test(m)?m:'Enregistrement impossible.'};}finally{c.release();}
}
