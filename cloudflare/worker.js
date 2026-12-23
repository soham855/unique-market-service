const PROJECT="service-hub-222ho";
const JWKS="https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";
let cache=null;
const CORS={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Methods":"GET,POST,PATCH,DELETE,OPTIONS","Access-Control-Allow-Headers":"Authorization,Content-Type"};
const out=(d,s=200)=>new Response(JSON.stringify(d),{status:s,headers:{...CORS,"Content-Type":"application/json","Cache-Control":"no-store"}});
const err=(m,s=400)=>out({ok:false,error:m},s);
function dec(s){s=s.replace(/-/g,"+").replace(/_/g,"/");return atob(s+"=".repeat((4-s.length%4)%4));}
async function verify(token){
 const p=token.split(".");if(p.length!==3)throw Error("Invalid token");
 const h=JSON.parse(dec(p[0])),c=JSON.parse(dec(p[1])),now=Math.floor(Date.now()/1000);
 if(h.alg!=="RS256"||!h.kid||c.aud!==PROJECT||c.iss!=="https://securetoken.google.com/"+PROJECT||!c.sub||c.exp<=now||c.iat>now+60||c.auth_time>now+60)throw Error("Invalid or expired Firebase token");
 if(!cache||cache.until<Date.now()){const r=await fetch(JWKS);if(!r.ok)throw Error("Identity validation unavailable");cache={keys:(await r.json()).keys,until:Date.now()+3600000};}
 const jwk=cache.keys.find(k=>k.kid===h.kid);if(!jwk)throw Error("Signing key not found");
 const key=await crypto.subtle.importKey("jwk",jwk,{name:"RSASSA-PKCS1-v1_5",hash:"SHA-256"},false,["verify"]);
 const sig=Uint8Array.from(dec(p[2]),x=>x.charCodeAt(0));
 if(!await crypto.subtle.verify("RSASSA-PKCS1-v1_5",key,sig,new TextEncoder().encode(p[0]+"."+p[1])))throw Error("Invalid token signature");
 return c;
}
const d10=x=>String(x||"").replace(/\D/g,"").slice(-10);
async function auth(req,env){
 const a=req.headers.get("Authorization")||"";if(!a.startsWith("Bearer "))throw Error("Sign in required");
 const c=await verify(a.slice(7)),phone=c.phone_number||"",n=d10(phone);
 if(!n||c.firebase?.sign_in_provider!=="phone")throw Error("Verified phone sign-in required");
 const matches=await env.DB.prepare("SELECT id,full_name,phone,role FROM profiles WHERE substr(replace(replace(replace(replace(replace(phone,'+',''),' ',''),'-',''),'(',''),')',''),-10)=? LIMIT 2").bind(n).all();
 if(!matches.results?.length)throw Error("Mobile number is not registered");
 if(matches.results.length!==1)throw Error("Mobile number matches multiple profiles; administrator must resolve duplicate records");
 const profile=matches.results[0];
 return {claims:c,profile,role:String(profile.role||"").toLowerCase()};
}
async function customer(env,u){return env.DB.prepare("SELECT * FROM customers WHERE profile_id=? OR user_id=? LIMIT 1").bind(u.profile.id,u.profile.id).first();}
async function complaintAccess(env,a,id){
 const row=await env.DB.prepare("SELECT id,customer_id,technician_id FROM complaints WHERE id=?").bind(id).first();
 if(!row)return {exists:false,allowed:false};
 if(a.role==="admin")return {exists:true,allowed:true,row};
 if(a.role==="technician")return {exists:true,allowed:row.technician_id===a.profile.id,row};
 if(a.role==="customer"){const cu=await customer(env,a);return {exists:true,allowed:!!cu&&row.customer_id===cu.id,row};}
 return {exists:true,allowed:false,row};
}
async function readLimitedBody(req,maxBytes){
 const reader=req.body?.getReader();
 if(!reader)return new Uint8Array();
 const chunks=[];let total=0;
 while(true){
  const {done,value}=await reader.read();
  if(done)break;
  total+=value.byteLength;
  if(total>maxBytes){await reader.cancel();return null;}
  chunks.push(value);
 }
 const bytes=new Uint8Array(total);let offset=0;
 for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}
 return bytes;
}
const uuid=()=>crypto.randomUUID();
function technicianEvidenceKey(key,uid,complaintId){const parts=String(key||"").split("/");return parts.length===3&&parts[0]===uid&&parts[1]===complaintId&&/^(before|after|signature)_\d{10,}\.(jpg|png)$/.test(parts[2]);}
async function paymentOtpHash(secret,paymentId,otp){const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);const sig=await crypto.subtle.sign("HMAC",key,new TextEncoder().encode(paymentId+":"+otp));return Array.from(new Uint8Array(sig),b=>b.toString(16).padStart(2,"0")).join("");}
const normalizeReport=r=>{if(!r)return null;const {customer_otp,...safe}=r;return {...safe,customer_otp_verified:safe.customer_otp_verified===true||Number(safe.customer_otp_verified)===1};};
const day=()=>{const d=new Date();return d.getUTCFullYear()+String(d.getUTCMonth()+1).padStart(2,"0")+String(d.getUTCDate()).padStart(2,"0");};
async function ticket(env,createdAt){
 const date=createdAt?new Date(createdAt):new Date();
 if(Number.isNaN(date.getTime()))throw Error("Invalid ticket creation date");
 const year=date.getUTCFullYear(),month=date.getUTCMonth()+1;
 const start=month>=4?year:year-1, end=start+1;
 const fy=String(start%100).padStart(2,"0")+String(end%100).padStart(2,"0");
 // Atomic allocation: next_number is the next sequence value, and never resets at FY rollover.
 const row=await env.DB.prepare("INSERT INTO complaint_ticket_counter (id,next_number) VALUES (1,2) ON CONFLICT(id) DO UPDATE SET next_number=next_number+1 RETURNING next_number-1 AS allocated").first();
 const n=Number(row?.allocated);
 if(!Number.isSafeInteger(n)||n<1)throw Error("Ticket number allocation failed");
 return "UM-"+fy+"/"+String(n).padStart(2,"0");
}
async function run(req,env){
 const u=new URL(req.url),p=u.pathname.replace(/\/+$/,"")||"/",m=req.method;
 if(m==="OPTIONS")return new Response(null,{status:204,headers:CORS});
 if(p==="/health"&&m==="GET"){const h=await env.DB.prepare("SELECT status FROM app_health WHERE id=1").first();return out({ok:true,service:"Unique Market API",database:true,storage:!!env.FILES,status:h?.status||"unknown"});}
 if(p==="/_internal/legacy-storage-copy"&&m==="POST"){
  const expected=env.MIGRATION_SECRET||"",provided=req.headers.get("X-Migration-Secret")||"";
  if(!expected)return err("Migration endpoint is locked: configure MIGRATION_SECRET",503);
  if(provided.length!==expected.length)return err("Unauthorized",401);
  let diff=0;for(let i=0;i<expected.length;i++)diff|=expected.charCodeAt(i)^provided.charCodeAt(i);
  if(diff!==0)return err("Unauthorized",401);
  const claim=await env.DB.prepare("INSERT OR IGNORE INTO legacy_storage_migrations (migration_key,copied_count,copied_bytes,completed_at) VALUES ('service-reports-public-pdf',0,0,'in_progress')").run();
  if(!claim.meta?.changes){
   const prior=await env.DB.prepare("SELECT copied_count,copied_bytes,completed_at FROM legacy_storage_migrations WHERE migration_key='service-reports-public-pdf'").first();
   if(prior?.completed_at==="in_progress")return out({ok:true,already_running:true,copied_count:prior?.copied_count||0,copied_bytes:prior?.copied_bytes||0});
   if(prior?.completed_at&&!String(prior.completed_at).startsWith("error:"))return out({ok:true,already_migrated:true,copied_count:prior.copied_count||0,copied_bytes:prior.copied_bytes||0});
   await env.DB.prepare("UPDATE legacy_storage_migrations SET completed_at='in_progress' WHERE migration_key='service-reports-public-pdf' AND completed_at=?").bind(prior?.completed_at||null).run();
  }
  try{
   const rows=await env.DB.prepare("SELECT object_key,content_type,size_bytes FROM legacy_storage_manifest ORDER BY object_key").all();
   let copiedBytes=0,copiedCount=0;const now=new Date().toISOString();
   for(const file of rows.results||[]){
    const key=String(file.object_key||"");if(!key||key.startsWith("/")||key.includes(".."))throw Error("Unsafe legacy object key");
    const encoded=key.split("/").map(encodeURIComponent).join("/");
    const response=await fetch("https://tfscvycomllamoubtlcf.supabase.co/storage/v1/object/public/service-reports/"+encoded);
    if(!response.ok)throw Error("Legacy object fetch failed for "+key+": HTTP "+response.status);
    const bytes=await response.arrayBuffer();
    if(bytes.byteLength!==Number(file.size_bytes))throw Error("Legacy object size mismatch for "+key+": expected "+file.size_bytes+", got "+bytes.byteLength);
    await env.FILES.put("legacy/service-reports/"+key,bytes,{httpMetadata:{contentType:file.content_type||"application/pdf"},customMetadata:{sourceBucket:"service-reports",migratedAt:now}});
    await env.DB.prepare("UPDATE legacy_storage_manifest SET copied_at=? WHERE object_key=?").bind(now,key).run();
    copiedBytes+=bytes.byteLength;copiedCount++;
   }
   await env.DB.prepare("UPDATE legacy_storage_migrations SET copied_count=?,copied_bytes=?,completed_at=? WHERE migration_key='service-reports-public-pdf'").bind(copiedCount,copiedBytes,now).run();
   return out({ok:true,copied_count:copiedCount,copied_bytes:copiedBytes,target_prefix:"legacy/service-reports/"});
  }catch(e){await env.DB.prepare("UPDATE legacy_storage_migrations SET completed_at=? WHERE migration_key='service-reports-public-pdf'").bind("error: "+String(e.message||e).slice(0,180)).run();return err("Legacy storage copy failed: "+String(e.message||e).slice(0,180),500);}
 }

 if(p==="/_internal/whatsapp"&&m==="POST"){
  const expected=String(env.WHATSAPP_SERVICE_TOKEN||""),provided=String(req.headers.get("X-WhatsApp-Service-Token")||"");
  if(!expected||expected.length<32)return err("WhatsApp service integration is not configured",503);
  if(provided.length!==expected.length)return err("Unauthorized",401);
  let diff=0;for(let i=0;i<expected.length;i++)diff|=expected.charCodeAt(i)^provided.charCodeAt(i);
  if(diff!==0)return err("Unauthorized",401);
  const b=await req.json().catch(()=>null);if(!b||typeof b!=="object")return err("Invalid request body");
  const action=String(b.action||""),phone=String(b.phone||"").replace(/\D/g,"");
  if(action==="mark_processed"){
   const key=String(b.idempotency_key||"").slice(0,240);if(!key)return err("Idempotency key required");
   const r=await env.DB.prepare("INSERT OR IGNORE INTO whatsapp_openwa_processed_events (idempotency_key,message_id) VALUES (?,?)").bind(key,String(b.message_id||"").slice(0,240)||null).run();
   return out({ok:true,processed:!!r.meta?.changes});
  }
  if(action==="get_conversation"){
   const r=await env.DB.prepare("SELECT phone,step,state,updated_at FROM whatsapp_conversation_sessions WHERE phone=? LIMIT 1").bind(phone).first();
   let state={};try{state=r?.state?JSON.parse(r.state):{};}catch{}
   return out({ok:true,data:r?{...r,state}:null});
  }
  if(action==="save_conversation"){
   if(!phone||phone.length<10)return err("Valid phone required");
   const step=String(b.step||"menu").slice(0,80),state=JSON.stringify(b.state||{}),now=new Date().toISOString();
   await env.DB.prepare("INSERT INTO whatsapp_conversation_sessions (phone,step,state,updated_at) VALUES (?,?,?,?) ON CONFLICT(phone) DO UPDATE SET step=excluded.step,state=excluded.state,updated_at=excluded.updated_at").bind(phone,step,state,now).run();
   return out({ok:true});
  }
  if(action==="clear_conversation"){
   if(!phone)return err("Phone required");
   await env.DB.prepare("DELETE FROM whatsapp_conversation_sessions WHERE phone=?").bind(phone).run();return out({ok:true});
  }
  if(action==="find_or_create_customer"){
   if(!phone||phone.length<10)return err("Valid phone required");
   const name=String(b.name||"WhatsApp Customer").slice(0,160),location=String(b.location||"").slice(0,1000),company=String(b.company_name||"").slice(0,200);
   let c=await env.DB.prepare("SELECT id,name,mobile,company_name,address FROM customers WHERE mobile=? LIMIT 1").bind(phone).first();
   if(c){const nextName=c.name||name,nextAddress=location||c.address||null,nextCompany=company||c.company_name||null;await env.DB.prepare("UPDATE customers SET name=?,address=?,company_name=? WHERE id=?").bind(nextName,nextAddress,nextCompany,c.id).run();return out({ok:true,data:{...c,name:nextName,address:nextAddress,company_name:nextCompany}});}
   const id=uuid(),code="WA-"+day()+"-"+crypto.randomUUID().slice(0,8).toUpperCase();
   await env.DB.prepare("INSERT INTO customers (id,name,mobile,company_name,address,created_at,customer_code,user_id,profile_id,email) VALUES (?,?,?,?,?,?,?,?,?,?)").bind(id,name,phone,company||null,location||null,new Date().toISOString(),code,null,null,null).run();
   return out({ok:true,data:{id,name,mobile:phone,company_name:company||null,address:location||null}},201);
  }
  if(action==="create_complaint"){
   if(!phone||phone.length<10)return err("Valid phone required");
   const name=String(b.name||"WhatsApp Customer").slice(0,160),location=String(b.location||"").slice(0,1000),company=String(b.company_name||"").slice(0,200),problem=String(b.problem||"").trim();
   if(!problem||!location)return err("Problem and service location are required");
   let c=await env.DB.prepare("SELECT id,profile_id,name,mobile,company_name FROM customers WHERE mobile=? LIMIT 1").bind(phone).first();
   if(!c){const id=uuid(),code="WA-"+day()+"-"+crypto.randomUUID().slice(0,8).toUpperCase();await env.DB.prepare("INSERT INTO customers (id,name,mobile,company_name,address,created_at,customer_code,user_id,profile_id,email) VALUES (?,?,?,?,?,?,?,?,?,?)").bind(id,name,phone,company||null,location,new Date().toISOString(),code,null,null,null).run();c={id,profile_id:null,name,mobile:phone,company_name:company||null};}
   const now=new Date().toISOString(),id=uuid(),tn=await ticket(env,now),priority=["urgent","normal","low"].includes(String(b.priority||"").toLowerCase())?String(b.priority).toLowerCase():"normal",lat=b.latitude==null?null:Number(b.latitude),lon=b.longitude==null?null:Number(b.longitude);
   await env.DB.prepare("INSERT INTO complaints (id,ticket_no,customer_id,category,service_type,title,description,address,location_text,latitude,longitude,status,priority,customer_name,customer_phone,company_name,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)").bind(id,tn,c.id,"WhatsApp Service Request","Service",problem,problem,location,location,Number.isFinite(lat)?lat:null,Number.isFinite(lon)?lon:null,"New",priority,name,phone,company||c.company_name||null,now,now).run();
   const admins=await env.DB.prepare("SELECT id FROM profiles WHERE lower(role)='admin'").all();
   for(const admin of admins.results||[])await env.DB.prepare("INSERT INTO notifications (id,user_id,complaint_id,title,message,type,created_at) VALUES (?,?,?,?,?,?,?)").bind(uuid(),admin.id,id,"New WhatsApp Complaint","New ticket "+tn+" received from "+name+".","complaint_update",now).run();
   if(c.profile_id)await env.DB.prepare("INSERT INTO notifications (id,user_id,complaint_id,title,message,type,created_at) VALUES (?,?,?,?,?,?,?)").bind(uuid(),c.profile_id,id,"Complaint Registered","Your ticket "+tn+" has been registered successfully.","complaint_update",now).run();
   return out({ok:true,data:{id,ticket_no:tn,status:"New",customer_id:c.id}},201);
  }
  if(action==="create_quote_lead"){
   if(!phone||phone.length<10)return err("Valid phone required");
   const dome=Math.max(0,Math.min(500,Number(b.dome_2mp_qty)||0)),bullet=Math.max(0,Math.min(500,Number(b.bullet_2mp_qty)||0)),total=dome+bullet;
   if(total<1)return err("At least one camera is required");
   const id=uuid(),now=new Date().toISOString();
   await env.DB.prepare("INSERT INTO whatsapp_quote_leads (id,phone,customer_name,company_name,location,dome_2mp_qty,bullet_2mp_qty,nvr_channel,hdd,power_supply,cable_90m_bundles,router,total_cameras,connector_qty,installation_camera_qty,status,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)").bind(id,phone,String(b.name||"").slice(0,160)||null,String(b.company_name||"").slice(0,200)||null,String(b.location||"").slice(0,1000)||null,dome,bullet,String(b.nvr_channel||"").slice(0,40)||null,String(b.hdd||"").slice(0,40)||null,String(b.power_supply||"").slice(0,40)||null,Math.max(0,Math.min(500,Number(b.cable_90m_bundles)||0)),String(b.router||"").slice(0,80)||null,total,total*3,total,"new",now,now).run();
   return out({ok:true,data:{id}},201);
  }
  if(action==="list_pending_events"){
   const cutoff=String(b.cutoff||"");if(!cutoff)return err("Cutoff timestamp required");
   const r=await env.DB.prepare("SELECT id,complaint_id,phone,customer_phone,event_type,message,status,created_at FROM whatsapp_notification_events WHERE status='pending' AND created_at>=? ORDER BY created_at ASC LIMIT 20").bind(cutoff).all();
   return out({ok:true,data:r.results||[]});
  }
  if(action==="update_event"){
   const id=String(b.id||"");const status=String(b.status||"");
   if(!id||!["sent","failed"].includes(status))return err("Valid event id and status required");
   const now=new Date().toISOString();
   await env.DB.prepare("UPDATE whatsapp_notification_events SET status=?,sent_at=?,error_message=? WHERE id=? AND status='pending'").bind(status,status==="sent"?now:null,status==="failed"?String(b.error_message||"").slice(0,500):null,id).run();
   return out({ok:true});
  }
  if(action==="lease_acquire"||action==="lease_renew"||action==="lease_release"){
   const holder=String(b.holder_id||"").slice(0,120),leaseName="baileys-primary",now=new Date(),nowIso=now.toISOString(),ttl=Math.max(30,Math.min(300,Number(b.ttl_seconds)||90)),expires=new Date(now.getTime()+ttl*1000).toISOString();
   if(!holder||holder.length<8)return err("Valid WhatsApp lease holder id required");
   if(action==="lease_acquire"){
    const r=await env.DB.prepare("INSERT INTO whatsapp_bot_leases (lease_name,holder_id,expires_at,updated_at) VALUES (?,?,?,?) ON CONFLICT(lease_name) DO UPDATE SET holder_id=excluded.holder_id,expires_at=excluded.expires_at,updated_at=excluded.updated_at WHERE whatsapp_bot_leases.expires_at<=? OR whatsapp_bot_leases.holder_id=excluded.holder_id").bind(leaseName,holder,expires,nowIso,nowIso).run();
    return out({ok:true,acquired:!!r.meta?.changes,expires_at:r.meta?.changes?expires:null});
   }
   if(action==="lease_renew"){
    const r=await env.DB.prepare("UPDATE whatsapp_bot_leases SET expires_at=?,updated_at=? WHERE lease_name=? AND holder_id=? AND expires_at>?").bind(expires,nowIso,leaseName,holder,nowIso).run();
    return out({ok:true,renewed:!!r.meta?.changes,expires_at:r.meta?.changes?expires:null});
   }
   const r=await env.DB.prepare("DELETE FROM whatsapp_bot_leases WHERE lease_name=? AND holder_id=?").bind(leaseName,holder).run();
   return out({ok:true,released:!!r.meta?.changes});
  }
  if(action==="rest"){
   const rawPath=String(b.path||"");
   if(!rawPath.startsWith("/")||rawPath.length>400||rawPath.includes(".."))return err("Invalid REST path");
   const url=new URL(rawPath,"https://internal.invalid"),table=url.pathname.slice(1);
   const allowed=new Set(["whatsapp_broadcast_contacts","customers","complaints","whatsapp_quote_leads","whatsapp_notification_events","profiles","challans","payment_settings","amc","bank_amc_visits","amc_contracts","sites","products","whatsapp_sales_leads","sales_followups","sales_offers","sales_offer_deliveries","technician_kb_articles","technician_sos_alerts","notifications"]);
   if(!allowed.has(table)||table.includes("/"))return err("Table is not allowed",403);
   const method=String(b.method||"GET").toUpperCase();
   if(!["GET","POST","PATCH"].includes(method))return err("REST method is not allowed",405);
   const info=await env.DB.prepare("PRAGMA table_info("+JSON.stringify(table)+")").all(),cols=new Set((info.results||[]).map(x=>x.name));
   if(!cols.size)return err("Table schema unavailable",404);
   const ident=x=>{if(!/^[A-Za-z_][A-Za-z0-9_]*$/.test(x)||!cols.has(x))throw Error("Column is not allowed: "+x);return '"'+x+'"';};
   const decode=v=>{if(v==="true")return 1;if(v==="false")return 0;return v;};
   const where=[],bind=[];
   for(const [key,value] of url.searchParams.entries()){
    if(["select","order","limit","on_conflict"].includes(key))continue;
    const col=ident(key),raw=String(value);
    if(raw.startsWith("not.is.")){const v=raw.slice(7);if(v!=="null")throw Error("Unsupported filter");where.push(col+" IS NOT NULL");}
    else if(raw.startsWith("is.")){const v=raw.slice(3);if(v==="null")where.push(col+" IS NULL");else if(v==="true"||v==="false"){where.push(col+" = ?");bind.push(decode(v));}else throw Error("Unsupported is filter");}
    else if(raw.startsWith("in.(")&&raw.endsWith(")")){const vals=raw.slice(4,-1).split(",");if(!vals.length||vals.length>100)throw Error("Invalid IN filter");where.push(col+" IN ("+vals.map(()=>"?").join(",")+")");bind.push(...vals.map(decode));}
    else {const dot=raw.indexOf(".");if(dot<1)throw Error("Invalid filter");const op=raw.slice(0,dot),v=decode(raw.slice(dot+1)),ops={eq:"=",neq:"<>",gt:">",gte:">=",lt:"<",lte:"<="};if(!ops[op])throw Error("Unsupported filter operator");where.push(col+" "+ops[op]+" ?");bind.push(v);}
   }
   const whereSql=where.length?" WHERE "+where.join(" AND "):"";
   const pref=String(b.prefer||"");
   if(method==="GET"){
    let select=String(url.searchParams.get("select")||"*"),relation=null;
    const rel=select.match(/,?([A-Za-z_][A-Za-z0-9_]*):([A-Za-z_][A-Za-z0-9_]*)\(([^)]*)\)/);
    if(rel){if(table!=="amc_contracts"||rel[1]!=="sites"||rel[2]!=="sites")return err("Unsupported relation select");const fields=rel[3].split(",").map(x=>{if(!["site_name","address","contact_email"].includes(x))throw Error("Relation column is not allowed");return x;});relation=fields;select=select.replace(rel[0],"");}
    const selected=select==="*"?"*":select.split(",").map(x=>ident(x.trim())).join(",");
    let sql="SELECT "+selected+" FROM \""+table+"\""+whereSql;
    const order=url.searchParams.get("order");if(order){const pieces=order.split(",").map(x=>{const [field,direction]=x.split(".");return ident(field)+" "+(direction==="desc"?"DESC":"ASC");});sql+=" ORDER BY "+pieces.join(",");}
    const limit=Math.max(1,Math.min(5000,Number(url.searchParams.get("limit")||100)));sql+=" LIMIT "+limit;
    const result=await env.DB.prepare(sql).bind(...bind).all();
    const rows=result.results||[];
    for(const row of rows){for(const k of ["tags"]){if(typeof row[k]==="string"&&row[k].startsWith("[")){try{row[k]=JSON.parse(row[k]);}catch{}}}}
    if(relation&&rows.length){const ids=[...new Set(rows.map(x=>x.site_id).filter(Boolean))];if(ids.length){const sites=await env.DB.prepare("SELECT id,"+relation.map(x=>'"'+x+'"').join(",")+" FROM sites WHERE id IN ("+ids.map(()=>"?").join(",")+")").bind(...ids).all();const byId=new Map((sites.results||[]).map(x=>[x.id,x]));for(const row of rows)row.sites=byId.get(row.site_id)||null;}else for(const row of rows)row.sites=null;}
    return out(rows);
   }
   if(method==="POST"){
    const body=b.body;if(!body||typeof body!=="object"||Array.isArray(body))return err("Object body required");
    const insertBody={...body};if(cols.has("id")&&!insertBody.id&&["whatsapp_broadcast_contacts","whatsapp_sales_leads","technician_sos_alerts"].includes(table))insertBody.id=uuid();const keys=Object.keys(insertBody);if(!keys.length||keys.length>60)return err("Invalid insert fields");
    const fields=keys.map(ident),values=keys.map(k=>Array.isArray(insertBody[k])?JSON.stringify(insertBody[k]):insertBody[k]);
    const conflict=String(url.searchParams.get("on_conflict")||"").split(",").filter(Boolean);
    for(const x of conflict)ident(x);
    const ignore=pref.includes("resolution=ignore-duplicates");
    let sql="INSERT "+(ignore?"OR IGNORE ":"")+"INTO \""+table+"\" ("+fields.join(",")+") VALUES ("+keys.map(()=>"?").join(",")+")";
    if(conflict.length&&!ignore){const updates=keys.filter(k=>!conflict.includes(k));if(updates.length)sql+=" ON CONFLICT ("+conflict.map(ident).join(",")+") DO UPDATE SET "+updates.map(k=>ident(k)+"=excluded."+ident(k)).join(",");else sql+=" ON CONFLICT ("+conflict.map(ident).join(",")+") DO NOTHING";}
    else if(conflict.length&&ignore)sql+=" ON CONFLICT ("+conflict.map(ident).join(",")+") DO NOTHING";
    const result=await env.DB.prepare(sql).bind(...values).run();
    if(pref.includes("return=representation")){const key=conflict.length?conflict:keys.filter(k=>k==="id"||k==="phone"||k==="file_name");if(key.length){const filters=key.map(k=>'"'+k+'"=?').join(" AND "),vals=key.map(k=>values[keys.indexOf(k)]);const row=await env.DB.prepare("SELECT * FROM \""+table+"\" WHERE "+filters+" LIMIT 1").bind(...vals).first();return out(row?[row]:[]);}}
    return out(null);
   }
   if(method==="PATCH"){
    const body=b.body;if(!body||typeof body!=="object"||Array.isArray(body))return err("Object body required");
    const keys=Object.keys(body);if(!keys.length||!where.length)return err("PATCH requires fields and filters");
    const sets=keys.map(k=>ident(k)+"=?").join(",");
    const values=keys.map(k=>Array.isArray(body[k])?JSON.stringify(body[k]):body[k]);
    const result=await env.DB.prepare("UPDATE \""+table+"\" SET "+sets+whereSql).bind(...values,...bind).run();
    if(pref.includes("return=representation")){const rows=await env.DB.prepare("SELECT * FROM \""+table+"\""+whereSql+" LIMIT 100").bind(...bind).all();return out(rows.results||[]);}
    return out(null);
   }
  }
  return err("Unsupported WhatsApp action",404);
 }

 if(p==="/v1/auth/me"&&m==="GET"){try{const a=await auth(req,env),c=a.role==="customer"?await customer(env,a):null;return out({ok:true,user:{id:a.profile.id,name:a.profile.full_name,phone:a.profile.phone,role:a.role,customer_id:c?.id||null}});}catch(e){return err(e.message,401);}}
 let a;try{a=await auth(req,env);}catch(e){return err(e.message,401);}
 if(p==="/v1/customer/profile"&&m==="GET"&&a.role==="customer"){const cu=await customer(env,a);return cu?out({ok:true,data:cu}):err("Customer record not found",404);}
 if(p==="/v1/technician/profile"&&m==="GET"&&a.role==="technician"){const t=await env.DB.prepare("SELECT id,name,mobile,status,profile_id FROM technicians WHERE profile_id=? LIMIT 1").bind(a.profile.id).first();return t?out({ok:true,data:t}):err("Technician record not found",404);}
 if(p==="/v1/customer/tickets"&&m==="GET"){if(a.role!=="customer")return err("Customer access required",403);const c=await customer(env,a);if(!c)return err("Customer record not found",404);const r=await env.DB.prepare("SELECT * FROM complaints WHERE customer_id=? ORDER BY created_at DESC LIMIT 200").bind(c.id).all();return out({ok:true,data:r.results||[]});}
 if(p==="/v1/customer/complaints"&&m==="POST"){if(a.role!=="customer")return err("Customer access required",403);const c=await customer(env,a);if(!c)return err("Customer record not found",404);const b=await req.json(),category=String(b.category||"").trim(),service=String(b.service_type||"").trim(),address=String(b.address||"").trim();if(!category||!service||!address)return err("Category, service type and address required");if(category.length>120||service.length>120||address.length>1000)return err("Input too long");const now=new Date().toISOString(),id=uuid(),tn=await ticket(env,now),lat=b.latitude==null?null:Number(b.latitude),lon=b.longitude==null?null:Number(b.longitude),visit=b.scheduled_visit_at?new Date(b.scheduled_visit_at):null;if(visit&&Number.isNaN(visit.getTime()))return err("Invalid preferred visit date");await env.DB.prepare("INSERT INTO complaints (id,ticket_no,customer_id,category,service_type,title,description,address,location_text,latitude,longitude,location_captured_at,scheduled_visit_at,scheduled_visit_date,status,priority,customer_name,customer_phone,company_name,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)").bind(id,tn,c.id,category,service,service+" - "+category,String(b.description||"").slice(0,4000),address,address,Number.isFinite(lat)?lat:null,Number.isFinite(lon)?lon:null,b.latitude==null?null:now,visit?visit.toISOString():null,b.scheduled_visit_date|| (visit?visit.toISOString().slice(0,10):null),visit?"Scheduled":"New","Normal",c.name,c.mobile,c.company_name,now,now).run();const adminProfiles=await env.DB.prepare("SELECT id FROM profiles WHERE lower(role)='admin'").all();for(const admin of adminProfiles.results||[])await env.DB.prepare("INSERT INTO notifications (id,user_id,complaint_id,title,message,type,created_at) VALUES (?,?,?,?,?,?,?)").bind(uuid(),admin.id,id,"New Customer Complaint","New ticket "+tn+" received from "+(c.name||"customer")+".","complaint_update",now).run();if(c.profile_id)await env.DB.prepare("INSERT INTO notifications (id,user_id,complaint_id,title,message,type,created_at) VALUES (?,?,?,?,?,?,?)").bind(uuid(),c.profile_id,id,"Complaint Registered","Your ticket "+tn+" has been registered successfully.","complaint_update",now).run();return out({ok:true,data:{id,ticket_no:tn,status:visit?"Scheduled":"New"}},201);}
 if(p==="/v1/technician/jobs"&&m==="GET"){if(a.role!=="technician")return err("Technician access required",403);const r=await env.DB.prepare("SELECT * FROM complaints WHERE technician_id=? ORDER BY scheduled_visit_at ASC,created_at DESC LIMIT 200").bind(a.profile.id).all();return out({ok:true,data:r.results||[]});}
 const ts=p.match(/^\/v1\/technician\/jobs\/([0-9a-f-]+)\/status$/i);
 if(ts&&m==="PATCH"){if(a.role!=="technician")return err("Technician access required",403);const b=await req.json(),s=String(b.status||"");if(!["Assigned","Scheduled","On The Way","Reached","In Service","Completed"].includes(s))return err("Invalid status");const j=await env.DB.prepare("SELECT id FROM complaints WHERE id=? AND technician_id=?").bind(ts[1],a.profile.id).first();if(!j)return err("Assigned job not found",404);const now=new Date().toISOString(),f=s==="In Service"?"started_at":s==="Completed"?"completed_at":"assigned_at";await env.DB.prepare("UPDATE complaints SET status=?, "+f+"=?,updated_at=? WHERE id=? AND technician_id=?").bind(s,now,now,ts[1],a.profile.id).run();if(s==="On The Way"||s==="Reached"){const customerRow=await env.DB.prepare("SELECT c.profile_id,co.ticket_no FROM complaints co JOIN customers c ON c.id=co.customer_id WHERE co.id=?").bind(ts[1]).first();if(customerRow?.profile_id)await env.DB.prepare("INSERT INTO notifications (id,user_id,complaint_id,title,message,type,created_at) VALUES (?,?,?,?,?,?,?)").bind(uuid(),customerRow.profile_id,ts[1],s==="Reached"?"Technician Reached":"Technician On The Way","Technician status for ticket "+(customerRow.ticket_no||ts[1])+": "+s+".","complaint_update",now).run();}return out({ok:true,status:s});}
 if(p==="/v1/admin/complaints"&&m==="GET"){if(a.role!=="admin")return err("Admin access required",403);const s=u.searchParams.get("status"),r=s?await env.DB.prepare("SELECT * FROM complaints WHERE status=? ORDER BY created_at DESC LIMIT 500").bind(s).all():await env.DB.prepare("SELECT * FROM complaints ORDER BY created_at DESC LIMIT 500").all();return out({ok:true,data:r.results||[]});}
 if(p==="/v1/admin/technicians"&&m==="GET"){if(a.role!=="admin")return err("Admin access required",403);const r=await env.DB.prepare("SELECT id,full_name,phone,role FROM profiles WHERE lower(role)='technician' ORDER BY full_name").all();return out({ok:true,data:r.results||[]});}
 const as=p.match(/^\/v1\/admin\/complaints\/([0-9a-f-]+)\/assign$/i);
 if(as&&m==="POST"){if(a.role!=="admin")return err("Admin access required",403);const b=await req.json(),t=String(b.technician_id||""),tech=await env.DB.prepare("SELECT id FROM profiles WHERE id=? AND lower(role)='technician'").bind(t).first();if(!tech)return err("Technician not found",404);const v=b.scheduled_visit_at?new Date(b.scheduled_visit_at).toISOString():null,now=new Date().toISOString();await env.DB.prepare("UPDATE complaints SET technician_id=?,status=?,assigned_at=?,scheduled_visit_at=?,scheduled_visit_date=?,resolution_notes=coalesce(?,resolution_notes),updated_at=? WHERE id=?").bind(t,v?"Scheduled":"Assigned",now,v,v?v.slice(0,10):null,String(b.note||"").slice(0,2000)||null,now,as[1]).run();const job=await env.DB.prepare("SELECT ticket_no,customer_id FROM complaints WHERE id=?").bind(as[1]).first();const customerRow=job?.customer_id?await env.DB.prepare("SELECT profile_id FROM customers WHERE id=?").bind(job.customer_id).first():null;const msg=v?"Your service visit is scheduled for "+v+".":"A technician has been assigned to your ticket.";if(customerRow?.profile_id)await env.DB.prepare("INSERT INTO notifications (id,user_id,complaint_id,title,message,type,created_at) VALUES (?,?,?,?,?,?,?)").bind(uuid(),customerRow.profile_id,as[1],v?"Visit Scheduled":"Technician Assigned",msg,"complaint_update",now).run();await env.DB.prepare("INSERT INTO notifications (id,user_id,complaint_id,title,message,type,created_at) VALUES (?,?,?,?,?,?,?)").bind(uuid(),t,as[1],v?"New Visit Scheduled":"New Job Assigned","Ticket "+(job?.ticket_no||as[1])+(v?" is scheduled for "+v: " has been assigned to you."),"technician_job",now).run();return out({ok:true});}
 if(p==="/v1/notifications/read-all"&&m==="PATCH"){await env.DB.prepare("UPDATE notifications SET read_at=? WHERE user_id=? AND read_at IS NULL").bind(new Date().toISOString(),a.profile.id).run();return out({ok:true});}
 const nr=p.match(/^\/v1\/notifications\/([0-9a-f-]+)\/read$/i);
 if(nr&&m==="PATCH"){await env.DB.prepare("UPDATE notifications SET read_at=? WHERE id=? AND user_id=?").bind(new Date().toISOString(),nr[1],a.profile.id).run();return out({ok:true});}
 if(p==="/v1/device-tokens"&&m==="POST"){const b=await req.json(),token=String(b.token||"").trim(),platform=String(b.platform||"other");if(!token||token.length>4096)return err("Invalid device token");await env.DB.prepare("INSERT INTO push_tokens (id,user_id,token,platform,created_at) VALUES (?,?,?,?,?) ON CONFLICT(user_id,token) DO UPDATE SET platform=excluded.platform").bind(uuid(),a.profile.id,token,platform,new Date().toISOString()).run();return out({ok:true});}
 if(p==="/v1/device-tokens"&&m==="DELETE"){const b=await req.json().catch(()=>({}));await env.DB.prepare("DELETE FROM push_tokens WHERE user_id=? AND token=?").bind(a.profile.id,String(b.token||"")).run();return out({ok:true});}
 if(p==="/v1/notifications"&&m==="GET"){const r=await env.DB.prepare("SELECT id,type,title,message,complaint_id,read_at,created_at FROM notifications WHERE user_id=? ORDER BY created_at DESC LIMIT 100").bind(a.profile.id).all();return out({ok:true,data:r.results||[]});}
 const ca=p.match(/^\/v1\/complaints\/([0-9a-f-]{36})\/attachments$/i);
 if(ca&&(m==="GET"||m==="POST")){
  const access=await complaintAccess(env,a,ca[1]);
  if(!access.exists)return err("Complaint not found",404);
  if(!access.allowed)return err("Complaint access denied",403);
  if(m==="GET"){
   const r=await env.DB.prepare("SELECT id,file_path,file_name,mime_type,file_size,created_at FROM complaint_attachments WHERE complaint_id=? ORDER BY created_at DESC LIMIT 50").bind(ca[1]).all();
   return out({ok:true,data:r.results||[]});
  }
  const type=(req.headers.get("Content-Type")||"").split(";")[0].trim().toLowerCase();
  if(!["image/jpeg","image/png","image/webp","video/mp4","application/pdf"].includes(type))return err("Unsupported attachment type",415);
  const declared=Number(req.headers.get("Content-Length")||0);
  if(declared>10*1024*1024)return err("File exceeds 10 MB",413);
  const bytes=await readLimitedBody(req,10*1024*1024);
  if(bytes===null)return err("File exceeds 10 MB",413);
  if(!bytes.byteLength)return err("Attachment cannot be empty",400);
  const rawName=String(u.searchParams.get("file_name")||"attachment").slice(0,255);
  const safeName=rawName.replace(/[^a-zA-Z0-9._-]/g,"_").slice(0,120)||"attachment";
  const id=uuid(),now=new Date().toISOString(),key="complaint-attachments/"+a.profile.id+"/"+ca[1]+"/"+id+"-"+safeName;
  await env.FILES.put(key,bytes,{httpMetadata:{contentType:type},customMetadata:{uploadedBy:a.profile.id,complaintId:ca[1]}});
  try{
   await env.DB.prepare("INSERT INTO complaint_attachments (id,complaint_id,file_path,file_type,created_at,uploaded_by,file_name,mime_type,file_size) VALUES (?,?,?,?,?,?,?,?,?)").bind(id,ca[1],key,type,now,a.profile.id,rawName,type,bytes.byteLength).run();
  }catch(e){await env.FILES.delete(key);throw e;}
  return out({ok:true,data:{id,complaint_id:ca[1],file_path:key,file_name:rawName,mime_type:type,file_size:bytes.byteLength,created_at:now}},201);
 }
 const caf=p.match(/^\/v1\/complaints\/([0-9a-f-]{36})\/attachments\/([0-9a-f-]{36})$/i);
 if(caf&&m==="GET"){
  const access=await complaintAccess(env,a,caf[1]);
  if(!access.exists)return err("Complaint not found",404);
  if(!access.allowed)return err("Complaint access denied",403);
  const file=await env.DB.prepare("SELECT file_path,file_name,mime_type FROM complaint_attachments WHERE id=? AND complaint_id=?").bind(caf[2],caf[1]).first();
  if(!file)return err("Attachment not found",404);
  const obj=await env.FILES.get(file.file_path);
  if(!obj)return err("Attachment content is not present in Cloudflare R2",404);
  const safeName=String(file.file_name||"attachment").replace(/[^a-zA-Z0-9._-]/g,"_").slice(0,120)||"attachment";
  return new Response(obj.body,{status:200,headers:{...CORS,"Content-Type":file.mime_type||obj.httpMetadata?.contentType||"application/octet-stream","Content-Disposition":"inline; filename=\""+safeName+"\"","X-Content-Type-Options":"nosniff","Cache-Control":"private, no-store"}});
 }
 if(p==="/v1/files"&&m==="GET"){const key=String(u.searchParams.get("key")||"");if(!key||key.length>300||key.includes("..")||key.startsWith("/"))return err("Invalid file key");let allowed=a.role==="admin";if(a.role==="technician")allowed=key.startsWith(a.claims.sub+"/");if(a.role==="customer"){const cu=await customer(env,a);if(cu){const own=await env.DB.prepare("SELECT sr.id FROM service_reports sr JOIN complaints co ON co.id=sr.complaint_id WHERE co.customer_id=? AND (sr.before_photo_url=? OR sr.after_photo_url=? OR sr.customer_signature=?) LIMIT 1").bind(cu.id,key,key,key).first();allowed=!!own;}}if(!allowed)return err("File access denied",403);const obj=await env.FILES.get(key);if(!obj)return err("File not found",404);return new Response(obj.body,{status:200,headers:{...CORS,"Content-Type":obj.httpMetadata?.contentType||"application/octet-stream","Cache-Control":"private, no-store"}});}
 if(p==="/v1/files"&&m==="POST"){if(!["technician","admin"].includes(a.role))return err("Technician/admin access required",403);const key=String(u.searchParams.get("key")||"");if(!key||key.length>300||key.includes("..")||key.startsWith("/"))return err("Invalid file key");const type=req.headers.get("Content-Type")||"";if(!/^(image\/(jpeg|png|webp)|application\/pdf)$/.test(type))return err("Unsupported file type",415);if(a.role==="technician"){const parts=key.split("/");if(parts.length!==3||parts[0]!==a.claims.sub||! /^[0-9a-f-]{36}$/i.test(parts[1])||! /^(before|after|signature)_\d{10,}\.(jpg|png)$/.test(parts[2]))return err("Technician evidence key must be scoped to your UID and assigned complaint",403);const assigned=await env.DB.prepare("SELECT id FROM complaints WHERE id=? AND technician_id=?").bind(parts[1],a.profile.id).first();if(!assigned)return err("Complaint is not assigned to this technician",403);if((parts[2].endsWith(".png")&&type!=="image/png")||(parts[2].endsWith(".jpg")&&type!=="image/jpeg"))return err("File extension and content type do not match",415);}const bytes=await req.arrayBuffer();if(bytes.byteLength>10*1024*1024)return err("File exceeds 10 MB",413);await env.FILES.put(key,bytes,{httpMetadata:{contentType:type},customMetadata:{uploadedBy:a.profile.id}});return out({ok:true,key,size:bytes.byteLength},201);}

 // Customer detail, service history, payment and AMC workflows.
 const cc=p.match(/^\/v1\/customer\/complaints\/([0-9a-f-]+)$/i);
 if(cc&&m==="GET"&&a.role==="customer"){const cu=await customer(env,a);if(!cu)return err("Customer record not found",404);const row=await env.DB.prepare("SELECT * FROM complaints WHERE id=? AND customer_id=?").bind(cc[1],cu.id).first();return row?out({ok:true,data:row}):err("Complaint not found",404);}
 const cv=p.match(/^\/v1\/customer\/complaints\/([0-9a-f-]+)\/visit$/i);
 if(cv&&m==="GET"&&a.role==="customer"){const cu=await customer(env,a);if(!cu)return err("Customer record not found",404);const owned=await env.DB.prepare("SELECT id FROM complaints WHERE id=? AND customer_id=?").bind(cv[1],cu.id).first();if(!owned)return err("Complaint not found",404);const row=await env.DB.prepare("SELECT * FROM service_visits WHERE complaint_id=? ORDER BY created_at DESC LIMIT 1").bind(cv[1]).first();if(!row)return out({ok:true,data:null});if(row.technician_id){const t=await env.DB.prepare("SELECT name,mobile FROM technicians WHERE id=?").bind(row.technician_id).first();if(t){row.technician_name=t.name;row.technician_mobile=t.mobile;}}return out({ok:true,data:row});}
 const cp=p.match(/^\/v1\/customer\/complaints\/([0-9a-f-]+)\/payments$/i);
 if(cp&&m==="GET"&&a.role==="customer"){const cu=await customer(env,a);if(!cu)return err("Customer record not found",404);const own=await env.DB.prepare("SELECT id FROM complaints WHERE id=? AND customer_id=?").bind(cp[1],cu.id).first();if(!own)return err("Complaint not found",404);const r=await env.DB.prepare("SELECT * FROM payments WHERE complaint_id=? AND customer_id=? ORDER BY created_at DESC").bind(cp[1],cu.id).all();return out({ok:true,data:r.results||[]});}
 if(cp&&m==="POST"&&a.role==="customer"){const cu=await customer(env,a);if(!cu)return err("Customer record not found",404);const own=await env.DB.prepare("SELECT id FROM complaints WHERE id=? AND customer_id=?").bind(cp[1],cu.id).first();if(!own)return err("Complaint not found",404);const b=await req.json(),amount=Number(b.amount),mode=String(b.mode||"").trim(),reference=String(b.reference_no||"").trim().slice(0,160);if(!Number.isFinite(amount)||amount<=0||amount>10000000||mode!=="UPI"||!reference)return err("Customer payments must be UPI with a valid UTR/reference number");const pend=await env.DB.prepare("SELECT id FROM payments WHERE complaint_id=? AND lower(coalesce(payment_status,status,'')) IN ('pending','pending verification','pending otp') LIMIT 1").bind(cp[1]).first();if(pend)return err("A payment is already pending verification",409);const id=uuid(),now=new Date().toISOString();await env.DB.prepare("INSERT INTO payments (id,customer_id,complaint_id,amount,mode,reference_no,payment_date,status,payment_status,source,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)").bind(id,cu.id,cp[1],amount,"UPI",reference,now.slice(0,10),"pending","Pending Verification","customer",now).run();return out({ok:true,data:{id,status:"pending",payment_status:"Pending Verification",amount,mode:"UPI"}},201);}
 const cr=p.match(/^\/v1\/customer\/complaints\/([0-9a-f-]+)\/report$/i);
 if(cr&&m==="GET"&&a.role==="customer"){const cu=await customer(env,a);if(!cu)return err("Customer record not found",404);const own=await env.DB.prepare("SELECT id FROM complaints WHERE id=? AND customer_id=?").bind(cr[1],cu.id).first();if(!own)return err("Complaint not found",404);const r=await env.DB.prepare("SELECT * FROM service_reports WHERE complaint_id=? ORDER BY created_at DESC LIMIT 1").bind(cr[1]).first();return out({ok:true,data:normalizeReport(r)});}
 const rev=p.match(/^\/v1\/customer\/complaints\/([0-9a-f-]+)\/review$/i);
 if(rev&&m==="GET"&&a.role==="customer"){const cu=await customer(env,a);if(!cu)return err("Customer record not found",404);const r=await env.DB.prepare("SELECT * FROM service_reviews WHERE complaint_id=? AND customer_id=?").bind(rev[1],cu.id).first();return out({ok:true,data:r||null});}
 if(rev&&m==="POST"&&a.role==="customer"){const cu=await customer(env,a);if(!cu)return err("Customer record not found",404);const own=await env.DB.prepare("SELECT id,status FROM complaints WHERE id=? AND customer_id=?").bind(rev[1],cu.id).first();if(!own||own.status!=="Completed")return err("Only completed services can be reviewed",403);const b=await req.json(),rating=Number(b.rating);if(!Number.isInteger(rating)||rating<1||rating>5)return err("Rating must be between 1 and 5");const existing=await env.DB.prepare("SELECT id FROM service_reviews WHERE complaint_id=? AND customer_id=?").bind(rev[1],cu.id).first();const now=new Date().toISOString(),id=existing?.id||uuid();if(existing)await env.DB.prepare("UPDATE service_reviews SET rating=?,feedback=?,updated_at=? WHERE id=?").bind(rating,String(b.feedback||"").slice(0,2000)||null,now,id).run();else await env.DB.prepare("INSERT INTO service_reviews (id,complaint_id,customer_id,rating,feedback,created_at,updated_at) VALUES (?,?,?,?,?,?,?)").bind(id,rev[1],cu.id,rating,String(b.feedback||"").slice(0,2000)||null,now,now).run();return out({ok:true,data:{id,rating}});}
 if(p==="/v1/customer/amc"&&m==="GET"&&a.role==="customer"){const cu=await customer(env,a);if(!cu)return err("Customer record not found",404);const r=await env.DB.prepare("SELECT * FROM amc_contracts WHERE customer_id IN (?,?) ORDER BY end_date DESC").bind(cu.profile_id||cu.id,cu.id).all();return out({ok:true,data:r.results||[]});}
 if(p==="/v1/customer/amc/renewals"&&m==="GET"&&a.role==="customer"){const cu=await customer(env,a);if(!cu)return err("Customer record not found",404);const r=await env.DB.prepare("SELECT * FROM amc_renewal_requests WHERE customer_id=? ORDER BY requested_at DESC").bind(cu.id).all();return out({ok:true,data:r.results||[]});}
 const arn=p.match(/^\/v1\/customer\/amc\/([0-9a-f-]+)\/renew$/i);
 if(arn&&m==="POST"&&a.role==="customer"){const cu=await customer(env,a);if(!cu)return err("Customer record not found",404);const contract=await env.DB.prepare("SELECT id FROM amc_contracts WHERE id=? AND customer_id IN (?,?)").bind(arn[1],cu.profile_id||cu.id,cu.id).first();if(!contract)return err("AMC contract not found",404);const b=await req.json().catch(()=>({})),existing=await env.DB.prepare("SELECT id FROM amc_renewal_requests WHERE amc_contract_id=? AND customer_id=?").bind(arn[1],cu.id).first(),now=new Date().toISOString();if(existing)await env.DB.prepare("UPDATE amc_renewal_requests SET notes=?,status='pending',requested_at=? WHERE id=?").bind(String(b.notes||"").slice(0,1000)||null,now,existing.id).run();else await env.DB.prepare("INSERT INTO amc_renewal_requests (id,amc_contract_id,customer_id,requested_at,status,notes) VALUES (?,?,?,?,?,?)").bind(uuid(),arn[1],cu.id,now,"pending",String(b.notes||"").slice(0,1000)||null).run();return out({ok:true});}
 
 // Cash payment OTP: technician requests; authenticated customer verifies.
 const tor=p.match(/^\/v1\/technician\/payments\/([0-9a-f-]+)\/request-otp$/i);
 if(tor&&m==="POST"&&a.role==="technician"){if(!env.PAYMENT_OTP_SECRET||String(env.PAYMENT_OTP_SECRET).length<32)return err("Cash OTP service is not configured securely",503);const pay=await env.DB.prepare("SELECT p.id,p.customer_id,p.complaint_id,p.amount,p.status,p.mode,p.source,p.recorded_by,co.ticket_no FROM payments p JOIN complaints co ON co.id=p.complaint_id WHERE p.id=?").bind(tor[1]).first();if(!pay||pay.mode!=="Cash"||pay.source!=="technician")return err("Cash technician payment not found",404);if(pay.recorded_by!==a.profile.id)return err("Payment does not belong to this technician",403);if(String(pay.status).toLowerCase()!=="pending")return err("Payment is not pending",409);const cu=await env.DB.prepare("SELECT profile_id FROM customers WHERE id=?").bind(pay.customer_id).first();if(!cu?.profile_id)return err("Customer app account is not linked; OTP cannot be delivered",409);const otp=String(crypto.getRandomValues(new Uint32Array(1))[0]%1000000).padStart(6,"0"),now=new Date(),expires=new Date(now.getTime()+5*60*1000),hash=await paymentOtpHash(env.PAYMENT_OTP_SECRET,tor[1],otp);await env.DB.prepare("INSERT INTO cash_payment_otp_challenges (payment_id,otp_hash,expires_at,attempts,used_at,requested_by,created_at,amount) VALUES (?,?,?,0,NULL,?,?,?) ON CONFLICT(payment_id) DO UPDATE SET otp_hash=excluded.otp_hash,expires_at=excluded.expires_at,attempts=0,used_at=NULL,requested_by=excluded.requested_by,created_at=excluded.created_at,amount=excluded.amount").bind(tor[1],hash,expires.toISOString(),a.profile.id,now.toISOString(),Number(pay.amount)).run();await env.DB.prepare("INSERT INTO notifications (id,user_id,complaint_id,title,message,type,created_at) VALUES (?,?,?,?,?,?,?)").bind(uuid(),cu.profile_id,pay.complaint_id,"Cash Payment OTP","Your cash payment of ₹"+Number(pay.amount).toLocaleString("en-IN")+" for ticket "+(pay.ticket_no||pay.complaint_id)+" needs verification. OTP: "+otp+". Valid for 5 minutes. Do not share it except to confirm this payment.","payment_update",now.toISOString()).run();return out({ok:true,expires_in_seconds:300,message:"OTP delivered to the customer's in-app notifications. Customer must enter it in their own app."});}
 const cov=p.match(/^\/v1\/customer\/payments\/([0-9a-f-]+)\/verify-otp$/i);
 if(cov&&m==="POST"&&a.role==="customer"){if(!env.PAYMENT_OTP_SECRET||String(env.PAYMENT_OTP_SECRET).length<32)return err("Cash OTP service is not configured securely",503);const cu=await customer(env,a);if(!cu)return err("Customer record not found",404);const pay=await env.DB.prepare("SELECT id,complaint_id,customer_id,amount,status,mode,source FROM payments WHERE id=? AND customer_id=?").bind(cov[1],cu.id).first();if(!pay||pay.mode!=="Cash"||pay.source!=="technician")return err("Cash payment not found",404);if(String(pay.status).toLowerCase()!=="pending")return err("Payment is not pending",409);const b=await req.json().catch(()=>({})),otp=String(b.otp||"").trim();if(!/^\d{6}$/.test(otp))return err("Enter the 6-digit OTP");const challenge=await env.DB.prepare("SELECT otp_hash,expires_at,attempts,used_at,amount FROM cash_payment_otp_challenges WHERE payment_id=?").bind(cov[1]).first();if(!challenge||challenge.used_at)return err("OTP missing or already used. Request a new OTP.",409);const now=new Date(),expiry=new Date(challenge.expires_at);if(!Number.isFinite(expiry.getTime())||expiry.getTime()<=now.getTime())return err("OTP expired. Request a new OTP.",409);if(Number(challenge.attempts)>=5)return err("Too many incorrect attempts. Request a new OTP.",429);if(Number(challenge.amount)!==Number(pay.amount))return err("Payment amount changed after OTP issuance. Request a new OTP.",409);const candidate=await paymentOtpHash(env.PAYMENT_OTP_SECRET,cov[1],otp),stored=String(challenge.otp_hash);let diff=candidate.length^stored.length;for(let i=0;i<Math.max(candidate.length,stored.length);i++)diff|=(candidate.charCodeAt(i)||0)^(stored.charCodeAt(i)||0);if(diff!==0){await env.DB.prepare("UPDATE cash_payment_otp_challenges SET attempts=attempts+1,locked_at=CASE WHEN attempts+1>=5 THEN ? ELSE locked_at END WHERE payment_id=? AND used_at IS NULL AND attempts=?").bind(now.toISOString(),cov[1],Number(challenge.attempts)).run();return err("Incorrect OTP",400);}const nowIso=now.toISOString();const batch=await env.DB.batch([
 env.DB.prepare("UPDATE cash_payment_otp_challenges SET used_at=?,verified_by=?,verified_at=? WHERE payment_id=? AND used_at IS NULL AND attempts<5 AND expires_at>? AND amount=? AND EXISTS (SELECT 1 FROM payments p WHERE p.id=? AND p.customer_id=? AND p.status='pending' AND p.amount=cash_payment_otp_challenges.amount)").bind(nowIso,cu.profile_id,nowIso,cov[1],nowIso,Number(pay.amount),cov[1],cu.id),
 env.DB.prepare("UPDATE payments SET status='confirmed',payment_status='Confirmed' WHERE id=? AND customer_id=? AND status='pending' AND EXISTS (SELECT 1 FROM cash_payment_otp_challenges c WHERE c.payment_id=? AND c.used_at IS NOT NULL AND c.verified_by=? AND c.verified_at=? AND c.attempts<5 AND c.expires_at>? AND c.amount=payments.amount)").bind(cov[1],cu.id,cov[1],cu.profile_id,nowIso,nowIso)
]);if(!batch[0]?.meta?.changes||!batch[1]?.meta?.changes)return err("OTP expired, locked, already used or payment is no longer pending.",409);const admins=await env.DB.prepare("SELECT id FROM profiles WHERE lower(role)='admin'").all();for(const admin of admins.results||[])await env.DB.prepare("INSERT INTO notifications (id,user_id,complaint_id,title,message,type,created_at) VALUES (?,?,?,?,?,?,?)").bind(uuid(),admin.id,pay.complaint_id,"Cash Payment Customer-Verified","Customer verified cash payment "+cov[1]+".","payment_update",now.toISOString()).run();return out({ok:true,verified:true,status:"confirmed"});}
 // Technician payment submission. Cash stays pending until customer OTP is verified.
 if(p==="/v1/technician/payments"&&m==="GET"&&a.role==="technician"){const r=await env.DB.prepare("SELECT p.*,co.ticket_no,co.customer_name FROM payments p LEFT JOIN complaints co ON co.id=p.complaint_id WHERE p.recorded_by=? AND p.source='technician' ORDER BY p.created_at DESC LIMIT 300").bind(a.profile.id).all();return out({ok:true,data:r.results||[]});}
 const tp=p.match(/^\/v1\/technician\/jobs\/([0-9a-f-]+)\/payments$/i);
 if(tp&&m==="POST"&&a.role==="technician"){const job=await env.DB.prepare("SELECT id,customer_id FROM complaints WHERE id=? AND technician_id=?").bind(tp[1],a.profile.id).first();if(!job)return err("Assigned job not found",404);const b=await req.json().catch(()=>({})),amount=Number(b.amount),mode=String(b.mode||"").trim();if(!Number.isFinite(amount)||amount<=0||amount>10000000)return err("Valid payment amount required");if(!["Cash","UPI"].includes(mode))return err("Payment mode must be Cash or UPI");const reference=String(b.reference_no||"").trim().slice(0,160);if(mode==="UPI"&&!reference)return err("UPI UTR/reference number is required");const pending=await env.DB.prepare("SELECT id FROM payments WHERE complaint_id=? AND source='technician' AND lower(coalesce(payment_status,status,'')) IN ('pending','pending otp','pending verification') LIMIT 1").bind(tp[1]).first();if(pending)return err("A technician payment is already pending verification",409);const now=new Date().toISOString(),id=uuid(),state=mode==="Cash"?"Pending OTP":"Pending Verification";await env.DB.prepare("INSERT INTO payments (id,customer_id,complaint_id,amount,mode,reference_no,payment_date,status,payment_status,source,recorded_by,notes,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)").bind(id,job.customer_id,tp[1],amount,mode,mode==="UPI"?reference:null,now.slice(0,10),"pending",state,"technician",a.profile.id,String(b.notes||"").slice(0,1000)||null,now).run();const customerRow=await env.DB.prepare("SELECT profile_id FROM customers WHERE id=?").bind(job.customer_id).first();const title=mode==="Cash"?"Cash Payment Verification Required":"UPI Payment Submitted";const message="Technician recorded ₹"+amount+" for service ticket "+tp[1]+". Status: "+state+".";if(customerRow?.profile_id)await env.DB.prepare("INSERT INTO notifications (id,user_id,complaint_id,title,message,type,created_at) VALUES (?,?,?,?,?,?,?)").bind(uuid(),customerRow.profile_id,tp[1],title,message,"payment_update",now).run();const admins=await env.DB.prepare("SELECT id FROM profiles WHERE lower(role)='admin'").all();for(const admin of admins.results||[])await env.DB.prepare("INSERT INTO notifications (id,user_id,complaint_id,title,message,type,created_at) VALUES (?,?,?,?,?,?,?)").bind(uuid(),admin.id,tp[1],"Technician Payment Submitted","Technician submitted ₹"+amount+" ("+mode+") for ticket "+tp[1]+". Status: "+state+".","payment_update",now).run();return out({ok:true,data:{id,complaint_id:tp[1],amount,mode,status:"pending",payment_status:state}},201);}
 // Technician service report lifecycle and evidence metadata.
 if(p==="/v1/technician/completed-jobs"&&m==="GET"&&a.role==="technician"){const r=await env.DB.prepare("SELECT * FROM complaints WHERE technician_id=? AND status='Completed' ORDER BY completed_at DESC LIMIT 300").bind(a.profile.id).all();return out({ok:true,data:r.results||[]});}
 if(p==="/v1/technician/reports"&&m==="GET"&&a.role==="technician"){const r=await env.DB.prepare("SELECT * FROM service_reports WHERE technician_id=? ORDER BY created_at DESC LIMIT 300").bind(a.profile.id).all();return out({ok:true,data:(r.results||[]).map(normalizeReport)});}
 const tr=p.match(/^\/v1\/technician\/jobs\/([0-9a-f-]+)\/report$/i);
 if(tr&&m==="GET"&&a.role==="technician"){const job=await env.DB.prepare("SELECT id FROM complaints WHERE id=? AND technician_id=?").bind(tr[1],a.profile.id).first();if(!job)return err("Assigned job not found",404);const r=await env.DB.prepare("SELECT * FROM service_reports WHERE complaint_id=? AND technician_id=? ORDER BY created_at DESC LIMIT 1").bind(tr[1],a.profile.id).first();return out({ok:true,data:normalizeReport(r)});}
 if(tr&&m==="POST"&&a.role==="technician"){const job=await env.DB.prepare("SELECT id FROM complaints WHERE id=? AND technician_id=?").bind(tr[1],a.profile.id).first();if(!job)return err("Assigned job not found",404);const b=await req.json().catch(()=>({})),tech=await env.DB.prepare("SELECT id FROM technicians WHERE profile_id=? LIMIT 1").bind(a.profile.id).first();if(!tech)return err("Technician master record missing",409);const now=new Date().toISOString();let visit=await env.DB.prepare("SELECT id FROM service_visits WHERE complaint_id=? AND technician_id=? AND completed_at IS NULL ORDER BY created_at DESC LIMIT 1").bind(tr[1],tech.id).first();if(!visit){const vid=uuid();await env.DB.prepare("INSERT INTO service_visits (id,complaint_id,technician_id,started_at,diagnosis,created_at) VALUES (?,?,?,?,?,?)").bind(vid,tr[1],tech.id,now,String(b.diagnosis||"").slice(0,2000)||null,now).run();visit={id:vid};}let report=await env.DB.prepare("SELECT id FROM service_reports WHERE complaint_id=? AND technician_id=? ORDER BY created_at DESC LIMIT 1").bind(tr[1],a.profile.id).first();if(!report){const rid=uuid(),otp=String(crypto.getRandomValues(new Uint32Array(1))[0]%900000+100000);await env.DB.prepare("INSERT INTO service_reports (id,complaint_id,service_visit_id,technician_id,diagnosis,customer_otp,customer_otp_verified,created_at,updated_at) VALUES (?,?,?,?,?,?,0,?,?)").bind(rid,tr[1],visit.id,a.profile.id,String(b.diagnosis||"").slice(0,2000)||null,otp,now,now).run();report={id:rid};}else await env.DB.prepare("UPDATE service_reports SET service_visit_id=?,diagnosis=?,updated_at=? WHERE id=?").bind(visit.id,String(b.diagnosis||"").slice(0,2000)||null,now,report.id).run();await env.DB.prepare("UPDATE complaints SET status='In Service',started_at=?,updated_at=? WHERE id=? AND technician_id=?").bind(now,now,tr[1],a.profile.id).run();const customerRow=await env.DB.prepare("SELECT c.profile_id,co.ticket_no FROM complaints co JOIN customers c ON c.id=co.customer_id WHERE co.id=?").bind(tr[1]).first();if(customerRow?.profile_id){const otpRow=await env.DB.prepare("SELECT customer_otp FROM service_reports WHERE id=?").bind(report.id).first();await env.DB.prepare("INSERT INTO notifications (id,user_id,complaint_id,title,message,type,created_at) VALUES (?,?,?,?,?,?,?)").bind(uuid(),customerRow.profile_id,tr[1],"Technician Started Service","Your technician has started service for ticket "+(customerRow.ticket_no||tr[1])+". Your in-app verification code is "+otpRow?.customer_otp+". Share it only after the work is completed.","complaint_update",now).run();}return out({ok:true,data:{report_id:report.id,service_visit_id:visit.id}});}
 const trv=p.match(/^\/v1\/technician\/reports\/([0-9a-f-]+)\/verify-otp$/i);
 if(trv&&m==="POST"&&a.role==="technician"){const reportId=trv[1],b=await req.json(),r=await env.DB.prepare("SELECT id,customer_otp,service_visit_id FROM service_reports WHERE id=? AND technician_id=?").bind(reportId,a.profile.id).first();if(!r)return err("Service report not found",404);if(String(r.customer_otp)!==String(b.otp||"").trim())return err("Invalid customer OTP",400);const now=new Date().toISOString();await env.DB.prepare("UPDATE service_reports SET customer_otp_verified=1,customer_approved_at=?,updated_at=? WHERE id=?").bind(now,now,reportId).run();if(r.service_visit_id)await env.DB.prepare("UPDATE service_visits SET customer_otp_verified=1 WHERE id=?").bind(r.service_visit_id).run();return out({ok:true});}
 const trp=p.match(/^\/v1\/technician\/reports\/([0-9a-f-]+)$/i);
 if(trp&&m==="PATCH"&&a.role==="technician"){const own=await env.DB.prepare("SELECT id,complaint_id FROM service_reports WHERE id=? AND technician_id=?").bind(trp[1],a.profile.id).first();if(!own)return err("Service report not found",404);const b=await req.json(),allowed=["diagnosis","work_summary","before_photo_url","after_photo_url","customer_signature","labour_amount","other_amount","parts_used"];const sets=[],vals=[];for(const k of allowed)if(Object.prototype.hasOwnProperty.call(b,k)){if(["before_photo_url","after_photo_url","customer_signature"].includes(k)&&!technicianEvidenceKey(b[k],a.claims.sub,own.complaint_id))return err("Evidence must belong to your UID and this report's complaint",403);if(["labour_amount","other_amount"].includes(k)){const amount=Number(b[k]);if(!Number.isFinite(amount)||amount<0||amount>1000000)return err("Labour and other charges must be between 0 and 1,000,000",400);vals.push(amount);}else vals.push(k==="parts_used"?JSON.stringify(b[k]):b[k]);sets.push(k+"=?");}if(!sets.length)return err("No supported report fields supplied");sets.push("updated_at=?");vals.push(new Date().toISOString(),trp[1]);await env.DB.prepare("UPDATE service_reports SET "+sets.join(",")+" WHERE id=? AND technician_id=?").bind(...vals,a.profile.id).run();return out({ok:true});}

 const tc=p.match(/^\/v1\/technician\/jobs\/([0-9a-f-]+)\/complete$/i);
 if(tc&&m==="POST"&&a.role==="technician"){const job=await env.DB.prepare("SELECT id FROM complaints WHERE id=? AND technician_id=?").bind(tc[1],a.profile.id).first();if(!job)return err("Assigned job not found",404);const b=await req.json(),r=await env.DB.prepare("SELECT * FROM service_reports WHERE complaint_id=? AND technician_id=? ORDER BY created_at DESC LIMIT 1").bind(tc[1],a.profile.id).first();if(!r)return err("Start service first",409);if(!r.customer_otp_verified||!r.before_photo_url||!r.after_photo_url||!r.customer_signature)return err("Customer OTP, before/after photos and signature are mandatory",409);if(!r.service_visit_id)return err("Service visit missing",409);const labour=Number(b.labour_amount??0),other=Number(b.other_amount??0);if(!Number.isFinite(labour)||!Number.isFinite(other)||labour<0||other<0||labour>1000000||other>1000000)return err("Labour and other charges must be between 0 and 1,000,000",400);const now=new Date().toISOString();await env.DB.prepare("UPDATE service_reports SET work_summary=?,parts_used=?,labour_amount=?,other_amount=?,updated_at=? WHERE id=?").bind(String(b.work_done||"").slice(0,4000)||null,JSON.stringify(b.parts_used?[{description:String(b.parts_used).slice(0,1000)}]:[]),labour,other,now,r.id).run();const tech=await env.DB.prepare("SELECT id FROM technicians WHERE profile_id=? LIMIT 1").bind(a.profile.id).first();await env.DB.prepare("UPDATE service_visits SET completed_at=?,work_done=?,parts_used=? WHERE id=? AND technician_id=?").bind(now,String(b.work_done||"").slice(0,4000)||null,String(b.parts_used||"").slice(0,1000)||null,r.service_visit_id,tech?.id||"").run();await env.DB.prepare("UPDATE complaints SET status='Completed',completed_at=?,updated_at=? WHERE id=? AND technician_id=?").bind(now,now,tc[1],a.profile.id).run();const customerRow=await env.DB.prepare("SELECT c.profile_id,co.ticket_no FROM complaints co JOIN customers c ON c.id=co.customer_id WHERE co.id=?").bind(tc[1]).first();if(customerRow?.profile_id)await env.DB.prepare("INSERT INTO notifications (id,user_id,complaint_id,title,message,type,created_at) VALUES (?,?,?,?,?,?,?)").bind(uuid(),customerRow.profile_id,tc[1],"Service Completed","Service for ticket "+(customerRow.ticket_no||tc[1])+" has been completed. Please review the service and payment.","service_completed",now).run();return out({ok:true,status:"Completed"});}
 
 // Admin operational dashboard, payment verification and AMC renewals.
 if(p==="/v1/admin/legacy-files"&&m==="GET"&&a.role==="admin"){const r=await env.DB.prepare("SELECT object_key,content_type,size_bytes,copied_at FROM legacy_storage_manifest ORDER BY object_key").all();return out({ok:true,data:r.results||[]});}
 if(p==="/v1/admin/summary"&&m==="GET"&&a.role==="admin"){const q=await env.DB.prepare("SELECT status,COUNT(*) n FROM complaints GROUP BY status").all(),t=await env.DB.prepare("SELECT COUNT(*) n FROM profiles WHERE lower(role)='technician'").first(),pay=await env.DB.prepare("SELECT lower(coalesce(payment_status,status,'')) state,SUM(amount) total FROM payments GROUP BY state").all();const counts={};for(const x of q.results||[])counts[String(x.status||"")]=x.n;let collected=0,pending=0;for(const x of pay.results||[]){if(["approved","paid","completed","confirmed"].includes(x.state))collected+=Number(x.total)||0;else if(x.state.startsWith("pending"))pending+=Number(x.total)||0;}const total=(q.results||[]).reduce((n,x)=>n+x.n,0);return out({ok:true,data:{total,open:total-(counts.Completed||0),new:counts.New||0,in_service:counts["In Service"]||0,completed:counts.Completed||0,technicians:t?.n||0,collected,pending_payment:pending}});}
 if(p==="/v1/admin/customers"&&m==="GET"&&a.role==="admin"){const r=await env.DB.prepare("SELECT * FROM customers ORDER BY created_at DESC LIMIT 1000").all();return out({ok:true,data:r.results||[]});}
 if(p==="/v1/admin/payments"&&m==="GET"&&a.role==="admin"){const s=u.searchParams.get("status"),sql="SELECT p.*,co.ticket_no,co.customer_name FROM payments p LEFT JOIN complaints co ON co.id=p.complaint_id "+(s?"WHERE lower(coalesce(p.payment_status,p.status,''))=lower(?) ":"")+"ORDER BY p.created_at DESC LIMIT 1000",r=s?await env.DB.prepare(sql).bind(s).all():await env.DB.prepare(sql).all();return out({ok:true,data:r.results||[]});}
 const ap=p.match(/^\/v1\/admin\/payments\/([0-9a-f-]+)$/i);
 if(ap&&m==="PATCH"&&a.role==="admin"){const b=await req.json().catch(()=>({})),raw=String(b.status||"").trim().toLowerCase();const target=raw==="rejected"?"rejected":["confirmed","approved","paid","completed"].includes(raw)?"confirmed":"";if(!target)return err("Status must be confirmed or rejected");const pay=await env.DB.prepare("SELECT * FROM payments WHERE id=?").bind(ap[1]).first();if(!pay)return err("Payment not found",404);const current=String(pay.status||"").toLowerCase();if(current===target)return out({ok:true,status:target,idempotent:true});if(current!=="pending")return err("Only pending payments can be confirmed or rejected",409);if(pay.mode==="Cash"&&pay.source==="technician"&&target==="confirmed")return err("Technician cash payments can only be confirmed by the customer OTP verification flow.",409);const suppliedAmount=b.amount==null?null:Number(b.amount);if(suppliedAmount!==null&&(!Number.isFinite(suppliedAmount)||suppliedAmount<=0||suppliedAmount>10000000))return err("Verified amount must be between 0 and 10000000");if(target==="confirmed"&&pay.amount==null&&suppliedAmount===null)return err("Verified payment amount is required before confirmation");const amount=suppliedAmount??pay.amount;const display=target==="confirmed"?"Confirmed":"Rejected",now=new Date().toISOString();await env.DB.prepare("UPDATE payments SET amount=?,status=?,payment_status=? WHERE id=? AND status=?").bind(amount,target,display,ap[1],"pending").run();const updated=await env.DB.prepare("SELECT status FROM payments WHERE id=?").bind(ap[1]).first();if(String(updated?.status||"").toLowerCase()!==target)return err("Payment state changed concurrently; refresh the ledger.",409);const cu=await env.DB.prepare("SELECT profile_id FROM customers WHERE id=?").bind(pay.customer_id).first();if(cu?.profile_id)await env.DB.prepare("INSERT INTO notifications (id,user_id,complaint_id,title,message,type,created_at) VALUES (?,?,?,?,?,?,?)").bind(uuid(),cu.profile_id,pay.complaint_id,target==="rejected"?"Payment Rejected":"Payment Confirmed","Payment of ₹"+amount+" status: "+display,"payment_update",now).run();return out({ok:true,status:target});}
 if(p==="/v1/admin/reports/complaints"&&m==="GET"&&a.role==="admin"){const r=await env.DB.prepare("SELECT id,ticket_no,complaint_no,status,service_type,category,technician_id,created_at,completed_at FROM complaints ORDER BY created_at DESC LIMIT 5000").all();return out({ok:true,data:r.results||[]});}
 if(p==="/v1/admin/reports/payments"&&m==="GET"&&a.role==="admin"){const r=await env.DB.prepare("SELECT id,amount,payment_date,payment_status,status,mode,complaint_id,customer_id,created_at FROM payments ORDER BY created_at DESC LIMIT 5000").all();return out({ok:true,data:r.results||[]});}
 if(p==="/v1/admin/reports/visits"&&m==="GET"&&a.role==="admin"){const r=await env.DB.prepare("SELECT id,complaint_id,technician_id,started_at,completed_at,created_at FROM service_visits ORDER BY created_at DESC LIMIT 5000").all();return out({ok:true,data:r.results||[]});}
 if(p==="/v1/admin/reports/technicians"&&m==="GET"&&a.role==="admin"){const r=await env.DB.prepare("SELECT id,name,status FROM technicians ORDER BY name").all();return out({ok:true,data:r.results||[]});}
 if(p==="/v1/admin/amc-renewals"&&m==="GET"&&a.role==="admin"){const r=await env.DB.prepare("SELECT ar.*,c.name customer_name,c.mobile customer_mobile,c.customer_code,ac.start_date,ac.end_date,ac.status contract_status FROM amc_renewal_requests ar LEFT JOIN customers c ON c.id=ar.customer_id LEFT JOIN amc_contracts ac ON ac.id=ar.amc_contract_id ORDER BY ar.requested_at DESC LIMIT 1000").all();const data=(r.results||[]).map(x=>({...x,customers:{name:x.customer_name,mobile:x.customer_mobile,customer_code:x.customer_code},amc_contracts:{start_date:x.start_date,end_date:x.end_date,status:x.contract_status}}));return out({ok:true,data});}
 const amr=p.match(/^\/v1\/admin\/amc-renewals\/([0-9a-f-]+)$/i);
 if(amr&&m==="PATCH"&&a.role==="admin"){const b=await req.json(),s=String(b.status||"").toLowerCase();if(!["contacted","approved","rejected"].includes(s))return err("Invalid AMC renewal status");const r=await env.DB.prepare("SELECT * FROM amc_renewal_requests WHERE id=?").bind(amr[1]).first();if(!r)return err("Renewal request not found",404);await env.DB.prepare("UPDATE amc_renewal_requests SET status=? WHERE id=?").bind(s,amr[1]).run();const cu=await env.DB.prepare("SELECT profile_id FROM customers WHERE id=?").bind(r.customer_id).first();if(cu?.profile_id){const msg=s==="contacted"?"Our team has received your AMC renewal request and will contact you.":s==="approved"?"Your AMC renewal request has been approved. Our team will contact you.":"Your AMC renewal request was rejected. Please contact Unique Market.";await env.DB.prepare("INSERT INTO notifications (id,user_id,title,message,type,created_at) VALUES (?,?,?,?,?,?)").bind(uuid(),cu.profile_id,"AMC Renewal Update",msg,"amc_renewal",new Date().toISOString()).run();}return out({ok:true});}

 return err("Not found",404);
}
export default {fetch(req,env){return run(req,env).catch(e=>out({ok:false,error:"Internal server error"},500));}};