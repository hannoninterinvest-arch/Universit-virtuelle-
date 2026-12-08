'use server';
import {z} from 'zod';
import {db} from '@/lib/db';
import {requireUser,isStaff} from '@/lib/access';
import {formSchema,validateAnswers} from '@/lib/program-forms';
import {emptyFields} from '@/lib/admissions';
import {isSafeLink} from '@/lib/academics';
import {minorAmount} from '@/lib/campus';
import {notify} from '@/lib/notifications';
import {revalidatePath} from 'next/cache';
import {after} from 'next/server';
import {deliverOutbox} from '@/lib/mail';
const uid=z.uuid(),date=z.union([z.iso.date(),z.literal('')]),targetKind=z.enum(['program','branch']);
function refresh(){for(const p of ['/formations','/administration','/espace-etudiant'])revalidatePath(p,'layout');}
export async function saveAdmissionWindow(input:unknown){
 const user=await requireUser();if(!await isStaff(user.id))return {ok:false,message:'Accès refusé.'};
 const r=z.object({kind:targetKind,id:uid,open:z.boolean(),start:date,end:date,requirements:z.string().trim().max(3000),tuition:z.coerce.number().min(0).max(1000000),currency:z.enum(['TND','EUR','USD'])}).safeParse(input);
 if(!r.success)return {ok:false,message:'Vérifiez les valeurs.'};const d=r.data;
 if(d.open&&(!d.start||!d.end||!d.requirements)||d.start&&d.end&&d.start>d.end)return {ok:false,message:'Renseignez les conditions et les dates valides avant ouverture.'};
 const table=d.kind==='program'?'programs':'catalogue_branches';
 const q=await db.query('UPDATE university.'+table+' SET enrollment_open=$1,admission_start=$2,admission_end=$3,requirements=$4,tuition_cents=$5,currency=$6,version=version+1 WHERE id=$7',[d.open,d.start||null,d.end||null,d.requirements,minorAmount(d.tuition,d.currency),d.currency,d.id]);refresh();return {ok:!!q.rowCount,message:q.rowCount?'Campagne enregistrée.':'Élément introuvable.'};
}
export async function submitAdmission(input:unknown){
 const user=await requireUser();const r=z.object({kind:targetKind,targetId:uid,version:z.number().int().nonnegative(),dossierId:uid,consent:z.literal(true),answers:z.unknown()}).safeParse(input);if(!r.success)return {ok:false,message:'Choisissez le PDF et confirmez votre candidature.'};
 const d=r.data,c=await db.connect();try{await c.query('BEGIN');
 const table=d.kind==='program'?'programs':'catalogue_branches',column=d.kind==='program'?'program_id':'branch_id';
 await c.query('SELECT id FROM university.'+table+' WHERE id=$1 FOR UPDATE',[d.targetId]);
 const target=(await c.query('SELECT * FROM university.admission_targets WHERE kind=$1 AND id=$2',[d.kind,d.targetId])).rows[0];
 const a=(await c.query('SELECT * FROM university.applications WHERE user_id=$1 AND '+column+'=$2 AND '+(d.kind==='branch'?'program_id IS NULL':'branch_id IS NULL')+' FOR UPDATE',[user.id,d.targetId])).rows[0];
 if(!target||a&&(!a.dossier_required||!['draft','needs_changes'].includes(a.status)||a.version!==d.version)||!a&&d.version!==0)throw Error('Dossier modifié ou non accessible.');
 const today=(await c.query("SELECT (now() AT TIME ZONE 'Africa/Tunis')::date::text AS day")).rows[0].day;
 const supplement=a?.status==='needs_changes'&&a.supplement_until&&String(a.supplement_until instanceof Date?a.supplement_until.toISOString().slice(0,10):a.supplement_until)>=today;
 if(!(target.visible&&target.open)&&!supplement)throw Error('La campagne de candidature est fermée.');
 if(a?.status==='needs_changes'&&a.supplement_until&&!supplement)throw Error('Le délai de complément est expiré.');
 if(!(await c.query('SELECT 1 FROM neon_auth."user" WHERE id=$1 AND "emailVerified" AND NOT coalesce(banned,false)',[user.id])).rowCount)throw Error('Vérifiez votre adresse e-mail avant de candidater.');
 const doc=(await c.query("SELECT id,sha256 FROM university.documents WHERE id=$1 AND owner_id=$2 AND purpose='admission' AND content_type='application/pdf' AND review_status<>'rejected'",[d.dossierId,user.id])).rows[0];if(!doc)throw Error('Le dossier doit être un PDF personnel valide.');
 if(a?.status==='needs_changes'&&a.dossier_id){const old=(await c.query('SELECT sha256 FROM university.documents WHERE id=$1',[a.dossier_id])).rows[0];if(old?.sha256===doc.sha256)throw Error('Déposez un nouveau PDF complet avec les pièces demandées.');}
 const f=d.kind==='program'?(await c.query('SELECT published_fields,published_version FROM university.program_admission_forms WHERE program_id=$1',[d.targetId])).rows[0]:null;
 const parsed=formSchema.safeParse(a?.form_snapshot??f?.published_fields??[]);if(!parsed.success)throw Error('Formulaire invalide.');
 const fields=parsed.data.filter(x=>x.type!=='document'),{answers,errors}=validateAnswers(fields,d.answers,true);
 if(Object.keys(errors).length){await c.query('ROLLBACK');return {ok:false,message:'Complétez les champs obligatoires.',errors};}
 const names=(user.name||'').trim().split(/\s+/),common={...emptyFields,firstName:names[0]||'',lastName:names.slice(1).join(' '),program:target.title};
 const saved=a?(await c.query("UPDATE university.applications SET dossier_id=$2,form_answers=$3::jsonb,status='submitted',submitted_at=now(),updated_at=now(),version=version+1 WHERE id=$1 RETURNING id",[a.id,doc.id,JSON.stringify(answers)])).rows[0]:(await c.query("INSERT INTO university.applications(user_id,"+column+",data,dossier_id,dossier_required,form_version,form_snapshot,form_answers,status,submitted_at) VALUES($1,$2,$3::jsonb,$4,true,$5,$6::jsonb,$7::jsonb,'submitted',now()) RETURNING id",[user.id,d.targetId,JSON.stringify(common),doc.id,f?.published_version??1,JSON.stringify(parsed.data),JSON.stringify(answers)])).rows[0];
 await c.query("INSERT INTO university.application_events(application_id,actor_id,event) VALUES($1,$2,'submitted')",[saved.id,user.id]);
 await c.query("WITH n AS (INSERT INTO university.notifications(user_id,title,body,href) SELECT user_id,'Nouvelle candidature',$1,$2 FROM university.staff_members RETURNING id) INSERT INTO university.email_outbox(notification_id) SELECT id FROM n",[target.title,'/administration/'+saved.id]);
 await c.query('COMMIT');refresh();after(()=>deliverOutbox().then(()=>{}));return {ok:true,message:'Votre dossier PDF a été transmis aux admissions.'};
 }catch(e){await c.query('ROLLBACK');const m=e instanceof Error?e.message:'';return {ok:false,message:/^(Dossier|La campagne|Le délai|Vérifiez|Déposez|Formulaire)/.test(m)?m:'Transmission impossible. Réessayez.'};}finally{c.release();}
}
export async function admissionFinance(input:unknown){
 const user=await requireUser();if(!await isStaff(user.id))return {ok:false,message:'Accès refusé.'};
 const schema=z.discriminatedUnion('kind',[
 z.object({kind:z.literal('invoice'),applicationId:uid,amount:z.coerce.number().positive().max(1000000),currency:z.enum(['TND','EUR','USD']),due:z.iso.date(),url:z.string().max(2048).refine(v=>!v||isSafeLink(v)),instructions:z.string().trim().max(3000)}),
 z.object({kind:z.literal('checkout'),applicationId:uid,url:z.string().max(2048).refine(v=>!v||isSafeLink(v))}),
 z.object({kind:z.literal('onsite'),applicationId:uid,amount:z.coerce.number().positive().max(1000000),method:z.enum(['cash','terminal','transfer','online']),reference:z.string().trim().min(3).max(180)})
 ]);const r=schema.safeParse(input);if(!r.success)return {ok:false,message:'Vérifiez les informations de règlement.'};const d=r.data,c=await db.connect();
 try{await c.query('BEGIN');const a=(await c.query("SELECT * FROM university.applications WHERE id=$1 AND status='accepted' FOR UPDATE",[d.applicationId])).rows[0];if(!a)throw Error('Admission non acceptée.');
 const i=(await c.query('SELECT * FROM university.invoices WHERE application_id=$1 AND NOT void FOR UPDATE',[a.id])).rows[0];
 if(d.kind==='invoice'){if(i)throw Error('Une facture existe déjà.');const amount=minorAmount(d.amount,d.currency);if(amount<=0)throw Error('Montant invalide.');await c.query("INSERT INTO university.invoices(application_id,student_id,title,amount_cents,currency,due_date,instructions,checkout_url,institution) VALUES($1,$2,$3,$4,$5,$6,$7,$8,coalesce((SELECT to_jsonb(s) FROM university.institution_settings s WHERE id=true),'{}'::jsonb))",[a.id,a.user_id,'Frais d’inscription — '+(a.data.program||'Admission'),amount,d.currency,d.due,d.instructions,d.url]);}
 else if(!i)throw Error('Créez d’abord la facture.');
 else if(d.kind==='checkout'){await c.query('UPDATE university.invoices SET checkout_url=$1 WHERE id=$2',[d.url,i.id]);}
 else {const amount=minorAmount(d.amount,i.currency),paid=Number((await c.query("SELECT coalesce(sum(amount_cents),0) AS total FROM university.payments WHERE invoice_id=$1 AND status IN ('verified','pending')",[i.id])).rows[0].total);if(amount<=0||paid+amount>i.amount_cents)throw Error('Montant supérieur au solde disponible ou versement en attente.');if((await c.query('SELECT 1 FROM university.payments WHERE invoice_id=$1 AND reference=$2',[i.id,d.reference])).rowCount)throw Error('Référence déjà enregistrée.');await c.query("INSERT INTO university.payments(invoice_id,student_id,amount_cents,reference,status,reviewed_by,method,review_note) VALUES($1,$2,$3,$4,'verified',$5,$6,'Encaissement confirmé par l’administration')",[i.id,a.user_id,amount,d.reference,user.id,d.method]);}
 await c.query("INSERT INTO university.academic_events(actor_id,entity_type,entity_id,changes) VALUES($1,$2,$3,$4::jsonb)",[user.id,'admission:'+d.kind,a.id,JSON.stringify(d)]);
 await notify(c,a.user_id,'Situation financière mise à jour','Consultez vos frais et versements.','/espace-etudiant/finances');await c.query('COMMIT');refresh();after(()=>deliverOutbox().then(()=>{}));return {ok:true,message:'Enregistrement effectué.'};
 }catch(e){await c.query('ROLLBACK');const m=e instanceof Error?e.message:'';return {ok:false,message:/^(Admission|Une facture|Montant|Créez|Référence)/.test(m)?m:'Enregistrement impossible.'};}finally{c.release();}
}
