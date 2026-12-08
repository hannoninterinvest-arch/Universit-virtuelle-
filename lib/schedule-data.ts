import 'server-only';
import {db} from './db';
import type {TimetableEntry} from './academics';
export async function teacherTimetable(userId:string){return (await db.query<TimetableEntry>(`SELECT t.id,t.class_id,t.subject_id,t.title,t.weekday,t.start_time::text,t.end_time::text,t.start_date::text,t.end_date::text,t.meeting_url,t.active,t.version,s.name AS subject_name,c.name AS class_name FROM university.timetable_entries t JOIN university.subjects s ON s.id=t.subject_id JOIN university.academic_classes c ON c.id=s.class_id JOIN university.teacher_assignments a ON a.subject_id=s.id AND a.user_id=$1 AND a.active WHERE t.active AND s.active AND c.active ORDER BY t.weekday,t.start_time`,[userId])).rows;}
