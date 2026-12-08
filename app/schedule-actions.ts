'use server';
import {z} from 'zod';
import {db} from '@/lib/db';
import {requireUser,isStaff} from '@/lib/access';
import {isTeacher} from '@/lib/campus-access';
import {weekDates,isSafeLink,sessionOccursOn} from '@/lib/academics';
import {planWeek,type Demand,type Window,type Occupied} from '@/lib/scheduling';
import type {PoolClient} from 'pg';
import {createHash} from 'node:crypto';
import {revalidatePath} from 'next/cache';
import {after} from 'next/server';
import {deliverOutbox} from '@/lib/mail';
import {notify,notifyClass} from '@/lib/notifications';
const time=z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const uid=z.uuid();
const configSchema=z.discriminatedUnion('kind',[
 z.object({kind:z.literal('availability'),userId:uid,weekday:z.coerce.number().int().min(1).max(7),start:time,end:time}),
 z.object({kind:z.literal('removeAvailability'),id:uid}),
 z.object({kind:z.literal('requirement'),subjectId:uid,sessions:z.coerce.number().int().min(1).max(10),minutes:z.coerce.number().int().min(30).max(240).refine(v=>v%15===0),sessionKind:z.enum(['CM','TD','TP','Examen','Rattrapage']),semester:z.string().trim().max(80),url:z.string().max(2048).refine(isSafeLink),active:z.boolean()}),
 z.object({kind:z.literal('closure'),date:z.iso.date(),label:z.string().trim().min(2).max(150)}),
 z.object({kind:z.literal('removeClosure'),date:z.iso.date()})
]);
function refresh(){for(const p of ['/administration','/enseignant','/espace-etudiant'])revalidatePath(p,'layout');}
export async function saveScheduleConfig(input:unknown){
 const user=await requireUser(),staff=await isStaff(user.id),r=configSchema.safeParse(input);if(!r.success)return {ok:false,message:'Vérifiez les champs.'};
 const d=r.data;if(!staff&&(!await isTeacher(user.id)||!['availability','removeAvailability'].includes(d.kind)))return {ok:false,message:'Accès refusé.'};
 const c=await db.connect();try{await c.query('BEGIN');await c.query('SELECT pg_advisory_xact_lock(92861001)');
 if(d.kind==='availability'){
 if(d.end<=d.start||(!staff&&d.userId!==user.id))throw Error('Créneau invalide.');
 if(!(await c.query('SELECT 1 FROM university.teacher_assignments WHERE user_id=$1 AND active LIMIT 1',[d.userId])).rowCount)throw Error('Enseignant non affecté.');
 await c.query('INSERT INTO university.teacher_availability(user_id,weekday,start_time,end_time) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',[d.userId,d.weekday,d.start,d.end]);
 }else if(d.kind==='removeAvailability'){await c.query('DELETE FROM university.teacher_availability WHERE id=$1 AND ($2 OR user_id=$3)',[d.id,staff,user.id]);}
 else if(d.kind==='requirement'){await c.query('INSERT INTO university.schedule_requirements(subject_id,sessions_per_week,minutes,kind,semester,meeting_url,active) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(subject_id) DO UPDATE SET sessions_per_week=excluded.sessions_per_week,minutes=excluded.minutes,kind=excluded.kind,semester=excluded.semester,meeting_url=excluded.meeting_url,active=excluded.active',[d.subjectId,d.sessions,d.minutes,d.sessionKind,d.semester,d.url,d.active]);}
 else if(d.kind==='closure'){await c.query('INSERT INTO university.schedule_closures(day,label) VALUES($1,$2) ON CONFLICT(day) DO UPDATE SET label=excluded.label',[d.date,d.label]);}
 else if(d.kind==='removeClosure'){await c.query('DELETE FROM university.schedule_closures WHERE day=$1',[d.date]);}
 await c.query('COMMIT');refresh();return {ok:true,message:'Configuration enregistrée.'};}catch{await c.query('ROLLBACK');return {ok:false,message:'Configuration impossible. Vérifiez les valeurs et les autorisations.'};}finally{c.release();}
}
async function makePlan(c:PoolClient,week:string,semester:string){
 const dates=weekDates(week);
 const demands=(await c.query<Demand>(`SELECT r.*,s.id AS subject_id,s.name AS subject_name,s.class_id,cl.name AS class_name,ARRAY(SELECT a.user_id::text FROM university.teacher_assignments a JOIN neon_auth."user" u ON u.id=a.user_id WHERE a.subject_id=s.id AND a.active AND u."emailVerified" AND NOT coalesce(u.banned,false) ORDER BY a.user_id) AS teachers FROM university.schedule_requirements r JOIN university.subjects s ON s.id=r.subject_id JOIN university.academic_classes cl ON cl.id=s.class_id WHERE r.active AND s.active AND cl.active AND ($1='' OR r.semester=$1) ORDER BY s.id LIMIT 301`,[semester])).rows;
 if(demands.length>300)throw Error('Trop de matières.');
 const windows=(await c.query<Window>('SELECT user_id,weekday,start_time::text,end_time::text FROM university.teacher_availability')).rows;
 const rows=(await c.query(`SELECT t.*,t.start_date::text,t.end_date::text,t.start_time::text,t.end_time::text,ARRAY(SELECT a.user_id::text FROM university.teacher_assignments a WHERE a.subject_id=t.subject_id AND a.active ORDER BY a.user_id) AS teachers FROM university.timetable_entries t JOIN university.subjects s ON s.id=t.subject_id JOIN university.academic_classes cl ON cl.id=t.class_id WHERE t.active AND s.active AND cl.active AND (t.start_date IS NULL OR t.start_date<=$2) AND (t.end_date IS NULL OR t.end_date>=$1)`,[dates[0],dates[6]])).rows;
 const occupied:Occupied[]=rows.flatMap(t=>dates.filter((date,i)=>sessionOccursOn(t,date,i+1)).map(date=>({...t,date,kind:t.session_kind})));
 const closed=(await c.query('SELECT day::text FROM university.schedule_closures WHERE day BETWEEN $1 AND $2',[dates[0],dates[6]])).rows.map(x=>x.day as string);
 const shared=(await c.query("SELECT DISTINCT least(a.class_id,b.class_id)::text||':'||greatest(a.class_id,b.class_id)::text AS pair FROM university.class_memberships a JOIN university.class_memberships b ON a.student_id=b.student_id AND a.class_id<b.class_id WHERE a.active AND b.active")).rows.map(x=>x.pair as string);
 const plan=planWeek(dates,demands,windows,occupied,closed,shared);
 return {...plan,fingerprint:createHash('sha256').update(JSON.stringify({dates,semester,slots:plan.slots,unplaced:plan.unplaced})).digest('hex'),week:dates[0]};
}
export async function generateSchedule(input:unknown){
 const user=await requireUser();if(!await isStaff(user.id))return {ok:false,message:'Accès réservé à l’administration.'};
 const r=z.object({week:z.iso.date(),semester:z.string().trim().max(80),publish:z.boolean(),fingerprint:z.string().max(64)}).safeParse(input);if(!r.success)return {ok:false,message:'Semaine invalide.'};
 const d=r.data,c=await db.connect();try{await c.query('BEGIN');await c.query('SELECT pg_advisory_xact_lock(92861001)');const plan=await makePlan(c,d.week,d.semester);
 if(d.publish){if(plan.fingerprint!==d.fingerprint){await c.query('ROLLBACK');return {ok:false,message:'La planification a changé. Générez une nouvelle proposition.'};}
 if(!plan.slots.length){await c.query('ROLLBACK');return {ok:false,message:'Aucune nouvelle séance à publier.'};}
 for(const s of plan.slots)await c.query('INSERT INTO university.timetable_entries(class_id,subject_id,title,weekday,start_time,end_time,start_date,end_date,meeting_url,active,session_kind) VALUES($1,$2,$3,$4,$5,$6,$7,$7,$8,true,$9)',[s.class_id,s.subject_id,s.subject_name+' — '+s.kind,s.weekday,s.start_time,s.end_time,s.date,s.meeting_url,s.kind]);
 for(const id of new Set(plan.slots.map(s=>s.class_id)))await notifyClass(c,id,'Emploi du temps publié','De nouvelles séances sont disponibles.','/espace-etudiant/emploi-du-temps');
 for(const id of new Set(plan.slots.flatMap(s=>s.teachers)))await notify(c,id,'Emploi du temps publié','De nouvelles séances sont disponibles.','/enseignant/emploi-du-temps');
 }await c.query('COMMIT');if(d.publish){refresh();after(()=>deliverOutbox().then(()=>{}));}return {ok:true,message:d.publish?'Séances publiées.':'Proposition calculée. Vérifiez les créneaux avant publication.',plan};}catch{await c.query('ROLLBACK');return {ok:false,message:'Planification impossible. Vérifiez les paramètres et les volumes.'};}finally{c.release();}
}
