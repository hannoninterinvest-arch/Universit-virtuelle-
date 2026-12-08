import 'server-only';
import {db} from '@/lib/db';
export async function activeLiveSessions(userId:string){
 return (await db.query(`SELECT l.id,l.title,l.started_at::text,l.expires_at::text,s.name AS subject_name,c.name AS class_name FROM university.live_sessions l JOIN university.subjects s ON s.id=l.subject_id JOIN university.academic_classes c ON c.id=s.class_id JOIN university.class_memberships m ON m.class_id=c.id AND m.student_id=$1 AND m.active WHERE l.ended_at IS NULL AND l.expires_at>now() AND s.active AND c.active ORDER BY l.started_at DESC`,[userId])).rows;
}
