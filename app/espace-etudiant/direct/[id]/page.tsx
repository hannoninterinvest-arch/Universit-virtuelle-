import {notFound} from 'next/navigation';
import {requireUser} from '@/lib/access';
import {db} from '@/lib/db';
import {isMember} from '@/lib/campus-access';
import {isSafeLink} from '@/lib/academics';
import {StudentLiveRoom} from '@/components/live-sessions';
import Link from 'next/link';
export default async function LivePage({params}:{params:Promise<{id:string}>}){
 const user=await requireUser(),{id}=await params;if(!/^[a-f0-9-]{36}$/i.test(id))notFound();
 const l=(await db.query('SELECT l.*,s.name AS subject_name,c.name AS class_name,(l.ended_at IS NULL AND l.expires_at>now()) AS live,p.portal_seconds,p.external_minutes FROM university.live_sessions l JOIN university.subjects s ON s.id=l.subject_id JOIN university.academic_classes c ON c.id=s.class_id LEFT JOIN university.live_presence p ON p.session_id=l.id AND p.student_id=$2 WHERE l.id=$1',[id,user.id])).rows[0];if(!l||!await isMember(user.id,l.subject_id))notFound();
 return <><div className="page-intro"><p className="eyebrow dark">{l.class_name} · {l.subject_name}</p><h1>{l.title}</h1><span className={'badge '+(l.live?'green':'neutral')}>{l.live?'En direct':'Séance terminée'}</span></div>{l.live&&isSafeLink(l.meeting_url)?<StudentLiveRoom id={id} url={l.meeting_url} initialSeconds={l.portal_seconds??0} externalMinutes={l.external_minutes??null}/>:<section className="panel"><h2>Bilan de connexion</h2><p>Portail : {Math.floor((l.portal_seconds??0)/60)} minutes observées.</p><p>Visioconférence : {l.external_minutes===null?'Non confirmée':l.external_minutes+' minutes confirmées'}</p><Link href="/espace-etudiant">Retour au tableau de bord</Link></section>}</>;
}
