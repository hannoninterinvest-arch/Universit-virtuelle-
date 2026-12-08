'use server';
import {z} from 'zod';
import {db} from '@/lib/db';
import {requireUser} from '@/lib/access';
import {canTeach,isMember} from '@/lib/campus-access';
import {revalidatePath} from 'next/cache';
import {validDriveLink} from '@/lib/drive-links';
import {notify,notifyClass} from '@/lib/notifications';
const id=z.uuid(),txt=z.string().trim().max(5000),title=z.string().trim().min(1).max(180),pos=z.coerce.number().int().min(0).max(10000),optId=z.union([id,z.literal('')]),version=z.coerce.number().int().nonnegative();
const schema=z.discriminatedUnion('op',[
 z.object({op:z.literal('chapter'),subjectId:id,id:optId,version,title,description:txt,position:pos,published:z.boolean()}),
 z.object({op:z.literal('item'),chapterId:id,id:optId,version,kind:z.enum(['course','video','td','tp']),title,description:txt,position:pos,published:z.boolean(),documentId:optId,videoId:optId,driveUrl:z.string().trim().max(2048).default(''),driveConfirmed:z.boolean().default(false),due:z.string().max(16),requiresReport:z.boolean()}),
 z.object({op:z.literal('report'),itemId:id,documentId:id}),
 z.object({op:z.literal('review'),reportId:id,version,feedback:txt,status:z.enum(['reviewed','revise'])})
]);
export async function chapterAction(input:unknown){
 const user=await requireUser(),parsed=schema.safeParse(input);if(!parsed.success)return {ok:false,message:'Champs invalides.'};const d=parsed.data,c=await db.connect();try{await c.query('BEGIN');let subjectId='';
 if(d.op==='chapter'){subjectId=d.subjectId;if(!await canTeach(user.id,subjectId))throw Error('Accès refusé.');
 const q=d.id?await c.query('UPDATE university.course_chapters SET title=$1,description=$2,position=$3,published=$4,version=version+1 WHERE id=$5 AND subject_id=$6 AND version=$7 RETURNING id',[d.title,d.description,d.position,d.published,d.id,subjectId,d.version]):await c.query('INSERT INTO university.course_chapters(subject_id,title,description,position,published,created_by) VALUES($1,$2,$3,$4,$5,$6) RETURNING id',[subjectId,d.title,d.description,d.position,d.published,user.id]);if(!q.rowCount)throw Error('Élément modifié. Rechargez la page.');
 if(d.published){const s=(await c.query('SELECT class_id FROM university.subjects WHERE id=$1',[subjectId])).rows[0];await notifyClass(c,s.class_id,'Chapitre disponible',d.title,'/espace-etudiant/matieres/'+subjectId);}
 }else if(d.op==='item'){
 const ch=(await c.query('SELECT * FROM university.course_chapters WHERE id=$1 FOR UPDATE',[d.chapterId])).rows[0];if(!ch||!await canTeach(user.id,ch.subject_id))throw Error('Accès refusé.');subjectId=ch.subject_id;
 const old=d.id?(await c.query('SELECT * FROM university.chapter_items WHERE id=$1 AND chapter_id=$2 AND version=$3 FOR UPDATE',[d.id,ch.id,d.version])).rows[0]:null;if(d.id&&!old)throw Error('Élément modifié. Rechargez la page.');
 if(old&&old.kind!==d.kind)throw Error('Type non modifiable après création.');
 if(d.driveUrl){if(!validDriveLink(d.driveUrl)||d.documentId||d.videoId)throw Error('Lien Google Drive invalide ou plusieurs sources sélectionnées.');if(d.published&&!d.driveConfirmed)throw Error('Confirmez le partage restreint du fichier Google Drive avant publication.');if(d.kind==='video'&&new URL(d.driveUrl).hostname!=='drive.google.com')throw Error('Lien vidéo Google Drive obligatoire.');}
 else if(d.kind==='video'){if(!d.videoId||d.documentId||!(await c.query("SELECT 1 FROM university.chapter_videos WHERE id=$1 AND chapter_id=$2 AND status='ready' AND (owner_id=$3 OR id=$4)",[d.videoId,ch.id,user.id,old?.video_id??null])).rowCount)throw Error('Déposez une vidéo valide.');}
 else if(d.videoId||d.documentId&&!(await c.query("SELECT 1 FROM university.documents WHERE id=$1 AND purpose='other' AND (owner_id=$2 OR id=$3) AND content_type IN ('application/pdf','application/vnd.openxmlformats-officedocument.wordprocessingml.document','application/vnd.openxmlformats-officedocument.presentationml.presentation','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')",[d.documentId,user.id,old?.document_id??null])).rowCount)throw Error('Support invalide.');
 if(d.kind==='course'&&!d.driveUrl&&!d.documentId&&!d.description)throw Error('Ajoutez un support ou du contenu.');
 if(['td','tp'].includes(d.kind)&&!d.driveUrl&&!d.documentId&&!d.description)throw Error('Ajoutez les consignes ou un fichier.');
 const due=d.due?new Date(d.due+':00+01:00'):null;if(due&&!Number.isFinite(due.getTime()))throw Error('Date invalide.');
 const req=['td','tp'].includes(d.kind)&&d.requiresReport;
 const args=[d.kind,d.title,d.description,d.position,d.published,d.documentId||null,d.videoId||null,req,req?due:null,d.driveUrl];
 if(old)await c.query('UPDATE university.chapter_items SET kind=$1,title=$2,description=$3,position=$4,published=$5,document_id=$6,video_id=$7,requires_report=$8,due_at=$9,drive_url=$10,version=version+1 WHERE id=$11',[...args,old.id]);
 else await c.query('INSERT INTO university.chapter_items(kind,title,description,position,published,document_id,video_id,requires_report,due_at,drive_url,chapter_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',[...args,ch.id]);
 }else if(d.op==='report'){
 const item=(await c.query('SELECT i.*,ch.subject_id,ch.published AS chapter_published FROM university.chapter_items i JOIN university.course_chapters ch ON ch.id=i.chapter_id WHERE i.id=$1 FOR UPDATE OF i,ch',[d.itemId])).rows[0];
 if(!item||!item.published||!item.chapter_published||!item.requires_report||!await isMember(user.id,item.subject_id))throw Error('Accès refusé.');subjectId=item.subject_id;
 if(item.due_at&&new Date(item.due_at).getTime()<Date.now())throw Error('Date limite dépassée.');
 const doc=(await c.query("SELECT id FROM university.documents WHERE id=$1 AND owner_id=$2 AND purpose='submission' AND content_type='application/pdf'",[d.documentId,user.id])).rows[0];if(!doc)throw Error('Compte rendu PDF obligatoire.');
 const old=(await c.query('SELECT * FROM university.chapter_reports WHERE item_id=$1 AND student_id=$2 FOR UPDATE',[item.id,user.id])).rows[0];
 if(old&&old.review_status!=='revise')throw Error('Compte rendu déjà remis. Demandez une autorisation de correction.');
 const r=old?(await c.query("UPDATE university.chapter_reports SET document_id=$1,submitted_at=now(),review_status='submitted',feedback='',reviewed_by=NULL,reviewed_at=NULL,version=version+1 WHERE id=$2 RETURNING id",[doc.id,old.id])).rows[0]:(await c.query('INSERT INTO university.chapter_reports(item_id,student_id,document_id) VALUES($1,$2,$3) RETURNING id',[item.id,user.id,doc.id])).rows[0];
 await c.query('INSERT INTO university.chapter_report_history(report_id,document_id) VALUES($1,$2)',[r.id,doc.id]);
 }else{
 const r=(await c.query('SELECT r.*,ch.subject_id FROM university.chapter_reports r JOIN university.chapter_items i ON i.id=r.item_id JOIN university.course_chapters ch ON ch.id=i.chapter_id WHERE r.id=$1 FOR UPDATE OF r',[d.reportId])).rows[0];
 if(!r||!await canTeach(user.id,r.subject_id))throw Error('Accès refusé.');subjectId=r.subject_id;if(r.version!==d.version)throw Error('Élément modifié. Rechargez la page.');if(d.status==='revise'&&!d.feedback)throw Error('Précisez les corrections attendues.');
 await c.query('UPDATE university.chapter_reports SET feedback=$1,review_status=$2,reviewed_by=$3,reviewed_at=now(),version=version+1 WHERE id=$4',[d.feedback,d.status,user.id,r.id]);await notify(c,r.student_id,'Compte rendu : retour pédagogique',d.feedback||'Votre compte rendu a été examiné.','/espace-etudiant/matieres/'+subjectId);
 }
 await c.query('COMMIT');revalidatePath('/enseignant/matieres/'+subjectId);revalidatePath('/espace-etudiant/matieres/'+subjectId);return {ok:true,message:'Enregistré.'};
 }catch(e){await c.query('ROLLBACK');const m=e instanceof Error?e.message:'';return {ok:false,message:/^(Accès|Élément|Type|Déposez|Support|Ajoutez|Date|Compte|Précisez|Lien|Confirmez)/.test(m)?m:'Enregistrement impossible.'};}finally{c.release();}
}
