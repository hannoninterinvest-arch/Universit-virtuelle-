import {test} from 'node:test';
import assert from 'node:assert/strict';
import {planWeek,type Demand} from '../lib/scheduling';
const dates=['2026-12-07','2026-12-08','2026-12-09','2026-12-10','2026-12-11','2026-12-12','2026-12-13'];
const d:Demand={subject_id:'s1',class_id:'c1',subject_name:'IT',class_name:'A',teachers:['t'],sessions_per_week:2,minutes:60,kind:'CM',semester:'S1',meeting_url:'https://meet.google.com/test'};
test('respects availability and avoids collisions across classes',()=>{const p=planWeek(dates,[d,{...d,subject_id:'s2',class_id:'c2',sessions_per_week:1}], [{user_id:'t',weekday:1,start_time:'08:00',end_time:'11:00'}],[],[],[]);assert.equal(p.slots.length,3);assert.equal(new Set(p.slots.map(s=>s.start_time)).size,3);});
test('reports blocked or unavailable sessions',()=>{const p=planWeek(dates,[d],[{user_id:'t',weekday:1,start_time:'08:00',end_time:'12:00'}],[],[dates[0]],[]);assert.equal(p.slots.length,0);assert.equal(p.unplaced[0].remaining,2);});
test('counts existing sessions toward demand',()=>{const p=planWeek(dates,[d],[{user_id:'t',weekday:1,start_time:'08:00',end_time:'12:00'}],[{...d,date:dates[0],start_time:'08:00',end_time:'09:00'}],[],[]);assert.equal(p.slots.length,1);assert.equal(p.slots[0].start_time,'09:00');});
