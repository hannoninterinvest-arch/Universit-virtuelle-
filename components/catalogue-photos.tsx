'use client';
import {useState} from 'react';
import {useRouter} from 'next/navigation';
export function CataloguePhotos({kind,id,slots}:{kind:'program'|'branch';id:string;slots:number[]}){
 const router=useRouter();const [busy,setBusy]=useState<number|null>(null),[message,setMessage]=useState(''),[versions,setVersions]=useState<Record<number,number>>({});
 async function change(slot:number,file?:File){
  if(file&&file.size>1572864){setMessage('Photo trop volumineuse : 1,5 Mo maximum.');return;}
  setBusy(slot);setMessage('');
  try{const fd=new FormData();if(file)fd.set('file',file);const r=await fetch('/api/catalogue-photos/'+kind+'/'+id+'/'+slot,{method:file?'POST':'DELETE',body:file?fd:undefined});const data=await r.json();if(!r.ok)throw new Error(data.error||'Opération impossible.');setVersions(v=>({...v,[slot]:Date.now()}));setMessage(file?'Photo enregistrée.':'Photo supprimée.');router.refresh();}catch(e){setMessage(e instanceof Error?e.message:'Opération impossible.');}finally{setBusy(null);}
 }
 return <section className="catalogue-photo-editor"><h3>Photos du catalogue (facultatives)</h3><p className="form-hint">JPEG, PNG ou WebP · 1,5 Mo maximum par photo. Les photos sont visibles sur le catalogue publié.</p><div className="catalogue-photo-grid">{[1,2].map(slot=><div className="catalogue-photo-slot" key={slot}><strong>{slot===1?'Photo principale':'Deuxième photo'}</strong>{slots.includes(slot)&&<img src={'/api/catalogue-photos/'+kind+'/'+id+'/'+slot+'?v='+(versions[slot]??0)} alt={'Aperçu de la photo '+slot}/>}<label>{slots.includes(slot)?'Remplacer la photo':'Ajouter une photo'}<input type="file" accept="image/jpeg,image/png,image/webp" disabled={busy!==null} onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void change(slot,f);}}/></label>{slots.includes(slot)&&<button className="button secondary small" type="button" disabled={busy!==null} onClick={()=>{if(window.confirm('Supprimer cette photo du catalogue ?'))void change(slot);}}>Supprimer</button>}</div>)}</div><p role="status">{busy!==null?'Enregistrement…':message}</p></section>;
}
