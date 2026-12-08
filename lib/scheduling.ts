export type Window={user_id:string;weekday:number;start_time:string;end_time:string};
export type Demand={subject_id:string;class_id:string;subject_name:string;class_name:string;teachers:string[];sessions_per_week:number;minutes:number;kind:string;semester:string;meeting_url:string};
export type Slot={subject_id:string;class_id:string;subject_name:string;class_name:string;teachers:string[];date:string;weekday:number;start_time:string;end_time:string;kind:string;meeting_url:string};
export type Occupied=Pick<Slot,'subject_id'|'class_id'|'teachers'|'date'|'start_time'|'end_time'|'kind'>;
const minute=(v:string)=>Number(v.slice(0,2))*60+Number(v.slice(3,5));
const clock=(v:number)=>String(Math.floor(v/60)).padStart(2,'0')+':'+String(v%60).padStart(2,'0');
export const overlap=(a:string,b:string,c:string,d:string)=>minute(a)<minute(d)&&minute(c)<minute(b);
export function planWeek(dates:string[],demands:Demand[],windows:Window[],existing:Occupied[],closed:string[],shared:string[]){
 const occupied=[...existing],slots:Slot[]=[],unplaced:{subject:string;className:string;remaining:number;reason:string}[]=[];
 const related=(a:string,b:string)=>a===b||shared.includes([a,b].sort().join(':'));
 const available=(id:string,day:number,start:string,end:string)=>windows.some(w=>w.user_id===id&&w.weekday===day&&minute(w.start_time)<=minute(start)&&minute(w.end_time)>=minute(end));
 for(const d of [...demands].sort((a,b)=>a.teachers.length-b.teachers.length||b.minutes-a.minutes||a.subject_id.localeCompare(b.subject_id))){
 let need=Math.max(0,d.sessions_per_week-existing.filter(x=>x.subject_id===d.subject_id&&x.kind===d.kind).length);
 if(!need)continue;
 if(!d.teachers.length){unplaced.push({subject:d.subject_name,className:d.class_name,remaining:need,reason:'Aucun enseignant affecté'});continue;}
 for(let n=0;n<d.sessions_per_week&&need;n++){
 const candidates=dates.map((date,i)=>({date,day:i+1,count:occupied.filter(s=>s.date===date&&s.subject_id===d.subject_id).length})).sort((a,b)=>a.count-b.count||a.day-b.day);let placed=false;
 for(const {date,day} of candidates){if(closed.includes(date))continue;
 for(let m=480;m+d.minutes<=1200;m+=15){const start=clock(m),end=clock(m+d.minutes);
 if(!d.teachers.every(t=>available(t,day,start,end)))continue;
 if(occupied.some(s=>s.date===date&&overlap(start,end,s.start_time,s.end_time)&&(related(s.class_id,d.class_id)||s.teachers.some(t=>d.teachers.includes(t)))))continue;
 const slot:Slot={subject_id:d.subject_id,class_id:d.class_id,subject_name:d.subject_name,class_name:d.class_name,teachers:d.teachers,date,weekday:day,start_time:start,end_time:end,kind:d.kind,meeting_url:d.meeting_url};slots.push(slot);occupied.push(slot);need--;placed=true;break;
 }if(placed)break;}if(!placed)break;
 }if(need)unplaced.push({subject:d.subject_name,className:d.class_name,remaining:need,reason:'Disponibilités ou créneaux insuffisants'});
 }return {slots,unplaced};
}
