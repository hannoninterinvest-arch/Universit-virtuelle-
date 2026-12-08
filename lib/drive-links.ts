export function validDriveLink(value:string):boolean{
 if(!value||value.length>2048)return false;
 try{const u=new URL(value);if(u.protocol!=='https:'||u.username||u.password||u.port)return false;
 if(u.hostname==='drive.google.com')return /^\/file\/d\/[A-Za-z0-9_-]{10,}(?:\/(?:view|preview))?\/?$/.test(u.pathname)||(u.pathname==='/open'&&/^[A-Za-z0-9_-]{10,}$/.test(u.searchParams.get('id')||''));
 if(u.hostname==='docs.google.com')return /^\/(?:document|presentation|spreadsheets)\/d\/[A-Za-z0-9_-]{10,}(?:\/(?:edit|view|preview|present))?\/?$/.test(u.pathname);
 return false;}catch{return false;}
}
