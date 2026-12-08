import Link from 'next/link';
import {requireUser} from '@/lib/access';
import {db} from '@/lib/db';
import {notFound,redirect} from 'next/navigation';
import {AdmissionDossier} from '@/components/admission-flow';
import {formSchema} from '@/lib/program-forms';
import {Badge} from '@/components/ui';
import {money} from '@/lib/campus';
export default async function CandidaturePage({searchParams}:{searchParams:Promise<{formation?:string;branche?:string}>}){
 const user=await requireUser(),params=await searchParams,kind=params.formation?'program':'branch',id=params.formation||params.branche||'';
 if(!/^[a-f0-9-]{36}$/i.test(id))notFound();
 const column=kind==='program'?'program_id':'branch_id';
 const [t,apps]=await Promise.all([db.query("SELECT *,admission_start::text AS start_day,admission_end::text AS end_day,(now() AT TIME ZONE 'Africa/Tunis')::date::text AS today FROM university.admission_targets WHERE kind=$1 AND id=$2",[kind,id]),db.query('SELECT *,supplement_until::text AS supplement_day FROM university.applications WHERE user_id=$1 AND '+column+'=$2 AND '+(kind==='branch'?'program_id IS NULL':'branch_id IS NULL'),[user.id,id])]);const target=t.rows[0],a=apps.rows[0];if(!target||!a&&!target.visible)notFound();
 if(a&&!a.dossier_required&&kind==='program')redirect('/espace-etudiant/inscription?formation='+id);
 const supplement=a?.status==='needs_changes'&&a.supplement_day&&a.supplement_day>=target.today;
 const editable=(!a||['draft','needs_changes'].includes(a.status))&&(a?.status==='needs_changes'&&a.supplement_day?!!supplement:!!(target.visible&&target.open));
 const f=kind==='program'?(await db.query('SELECT published_fields FROM university.program_admission_forms WHERE program_id=$1',[id])).rows[0]:null,parsed=formSchema.safeParse(a?.form_snapshot??f?.published_fields??[]);const fields=parsed.success?parsed.data.filter(x=>x.type!=='document'):[];
 const docLabels=parsed.success?parsed.data.filter(x=>x.type==='document').map(x=>x.label+(x.required?' (obligatoire)':'')):[];
 const i=a?(await db.query("SELECT i.*,coalesce((SELECT sum(p.amount_cents) FROM university.payments p WHERE p.invoice_id=i.id AND p.status='verified'),0) AS paid FROM university.invoices i WHERE application_id=$1 AND NOT void",[a.id])).rows[0]:null;
 return <><div className="page-intro"><Link href="/espace-etudiant/inscription">Mes candidatures</Link><h1>{target.title}</h1><p>{user.name} · {user.email}</p>{!user.emailVerified&&<p className="notice notice-info">Vérifiez votre adresse e-mail pour transmettre votre dossier. <Link href={'/auth/verify-email?redirectTo='+encodeURIComponent('/espace-etudiant/candidature?'+(kind==='program'?'formation=':'branche=')+id)}>Vérifier mon adresse</Link></p>}{a&&<Badge status={a.status}/>}<p>Campagne : {target.start_day||'—'} au {target.end_day||'—'} (heure de Tunis)</p></div><section className="panel"><h2>Conditions et pièces requises</h2><p className="preserve-text">{target.requirements||'Conditions à préciser par les admissions.'}</p>{docLabels.map(x=><p key={x}>• {x}</p>)}{a?.admin_note&&<div className="notice notice-info">{a.admin_note}{a.supplement_day&&<p>Complément avant le {a.supplement_day} inclus.</p>}</div>}</section>{a?.status==='accepted'?<section className="panel section-gap"><h2>Admission acceptée — règlement</h2>{i?<><p>{money(i.paid,i.currency)} réglé sur {money(i.amount_cents,i.currency)}.</p><strong>{Number(i.paid)>=i.amount_cents?'Inscription réglée':'Paiement restant à confirmer'}</strong><p><Link className="button" href="/espace-etudiant/finances">Consulter la facture et payer</Link></p></>:<p>Le service des admissions préparera votre facture. Aucun paiement n’est demandé avant émission.</p>}</section>:null}{!editable&&!a?<section className="panel"><h2>Inscriptions fermées</h2><Link href="/formations">Retour au catalogue</Link></section>:<AdmissionDossier key={a?.version??0} kind={kind} targetId={id} version={a?.version??0} initialDossier={a?.dossier_id??''} initialAnswers={a?.form_answers??{}} fields={fields} editable={!!editable}/>}</>;
}
