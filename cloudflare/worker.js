const PROJECT="service-hub-222ho";
const JWKS="https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";
let cache=null;
const CORS={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Methods":"GET,POST,PATCH,OPTIONS","Access-Control-Allow-Headers":"Authorization,Content-Type"};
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
 const c=await verify(a.slice(7)),phone=c.phone_number||"",n=d10(phone);if(!n)throw Error("Verified mobile required");
 const profile=await env.DB.prepare("SELECT id,full_name,phone,role FROM profiles WHERE replace(replace(replace(phone,'+',''),' ',''),'-','') LIKE ? LIMIT 1").bind("%"+n).first();
 if(!profile)throw Error("Mobile number is not registered");
 return {claims:c,profile,role:String(profile.role||"").toLowerCase()};
}
async function customer(env,u){return env.DB.prepare("SELECT * FROM customers WHERE profile_id=? OR user_id=? LIMIT 1").bind(u.profile.id,u.profile.id).first();}
const uuid=()=>crypto.randomUUID();
const day=()=>{const d=new Date();return d.getUTCFullYear()+String(d.getUTCMonth()+1).padStart(2,"0")+String(d.getUTCDate()).padStart(2,"0");};
async function ticket(env){for(let i=0;i<8;i++){const n=crypto.getRandomValues(new Uint32Array(1))[0]%1000000;const t="UMWA-"+day()+"-"+String(n).padStart(6,"0");if(!await env.DB.prepare("SELECT 1 FROM complaints WHERE ticket_no=?").bind(t).first())return t;}throw Error("Ticket number allocation failed");}
async function run(req,env){
 const u=new URL(req.url),p=u.pathname.replace(/\/+$/,"")||"/",m=req.method;
 if(m==="OPTIONS")return new Response(null,{status:204,headers:CORS});
 if(p==="/health"&&m==="GET"){const h=await env.DB.prepare("SELECT status FROM app_health WHERE id=1").first();return out({ok:true,service:"Unique Market API",database:true,storage:!!env.FILES,status:h?.status||"unknown"});}
 if(p==="/v1/auth/me"&&m==="GET"){try{const a=await auth(req,env),c=a.role==="customer"?await customer(env,a):null;return out({ok:true,user:{id:a.profile.id,name:a.profile.full_name,phone:a.profile.phone,role:a.role,customer_id:c?.id||null}});}catch(e){return err(e.message,401);}}
 let a;try{a=await auth(req,env);}catch(e){return err(e.message,401);}
 if(p==="/v1/customer/tickets"&&m==="GET"){if(a.role!=="customer")return err("Customer access required",403);const c=await customer(env,a);if(!c)return err("Customer record not found",404);const r=await env.DB.prepare("SELECT * FROM complaints WHERE customer_id=? ORDER BY created_at DESC LIMIT 200").bind(c.id).all();return out({ok:true,data:r.results||[]});}
 if(p==="/v1/customer/complaints"&&m==="POST"){if(a.role!=="customer")return err("Customer access required",403);const c=await customer(env,a);if(!c)return err("Customer record not found",404);const b=await req.json(),category=String(b.category||"").trim(),service=String(b.service_type||"").trim(),address=String(b.address||"").trim();if(!category||!service||!address)return err("Category, service type and address required");if(category.length>120||service.length>120||address.length>1000)return err("Input too long");const now=new Date().toISOString(),id=uuid(),tn=await ticket(env),lat=b.latitude==null?null:Number(b.latitude),lon=b.longitude==null?null:Number(b.longitude),visit=b.scheduled_visit_at?new Date(b.scheduled_visit_at):null;if(visit&&Number.isNaN(visit.getTime()))return err("Invalid preferred visit date");await env.DB.prepare("INSERT INTO complaints (id,ticket_no,customer_id,category,service_type,title,description,address,location_text,latitude,longitude,location_captured_at,scheduled_visit_at,scheduled_visit_date,status,priority,customer_name,customer_phone,company_name,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)").bind(id,tn,c.id,category,service,service+" - "+category,String(b.description||"").slice(0,4000),address,address,Number.isFinite(lat)?lat:null,Number.isFinite(lon)?lon:null,b.latitude==null?null:now,visit?visit.toISOString():null,b.scheduled_visit_date|| (visit?visit.toISOString().slice(0,10):null),visit?"Scheduled":"New","Normal",c.name,c.mobile,c.company_name,now,now).run();return out({ok:true,data:{id,ticket_no:tn,status:"New"}},201);}
 if(p==="/v1/technician/jobs"&&m==="GET"){if(a.role!=="technician")return err("Technician access required",403);const r=await env.DB.prepare("SELECT * FROM complaints WHERE technician_id=? ORDER BY scheduled_visit_at ASC,created_at DESC LIMIT 200").bind(a.profile.id).all();return out({ok:true,data:r.results||[]});}
 const ts=p.match(/^\/v1\/technician\/jobs\/([0-9a-f-]+)\/status$/i);
 if(ts&&m==="PATCH"){if(a.role!=="technician")return err("Technician access required",403);const b=await req.json(),s=String(b.status||"");if(!["Assigned","Scheduled","On The Way","Reached","In Service","Completed"].includes(s))return err("Invalid status");const j=await env.DB.prepare("SELECT id FROM complaints WHERE id=? AND technician_id=?").bind(ts[1],a.profile.id).first();if(!j)return err("Assigned job not found",404);const now=new Date().toISOString(),f=s==="In Service"?"started_at":s==="Completed"?"completed_at":"assigned_at";await env.DB.prepare("UPDATE complaints SET status=?, "+f+"=?,updated_at=? WHERE id=? AND technician_id=?").bind(s,now,now,ts[1],a.profile.id).run();return out({ok:true,status:s});}
 if(p==="/v1/admin/complaints"&&m==="GET"){if(a.role!=="admin")return err("Admin access required",403);const s=u.searchParams.get("status"),r=s?await env.DB.prepare("SELECT * FROM complaints WHERE status=? ORDER BY created_at DESC LIMIT 500").bind(s).all():await env.DB.prepare("SELECT * FROM complaints ORDER BY created_at DESC LIMIT 500").all();return out({ok:true,data:r.results||[]});}
 if(p==="/v1/admin/technicians"&&m==="GET"){if(a.role!=="admin")return err("Admin access required",403);const r=await env.DB.prepare("SELECT id,full_name,phone,role FROM profiles WHERE role='technician' ORDER BY full_name").all();return out({ok:true,data:r.results||[]});}
 const as=p.match(/^\/v1\/admin\/complaints\/([0-9a-f-]+)\/assign$/i);
 if(as&&m==="POST"){if(a.role!=="admin")return err("Admin access required",403);const b=await req.json(),t=String(b.technician_id||""),tech=await env.DB.prepare("SELECT id FROM profiles WHERE id=? AND role='technician'").bind(t).first();if(!tech)return err("Technician not found",404);const v=b.scheduled_visit_at?new Date(b.scheduled_visit_at).toISOString():null,now=new Date().toISOString();await env.DB.prepare("UPDATE complaints SET technician_id=?,status=?,assigned_at=?,scheduled_visit_at=?,scheduled_visit_date=?,updated_at=? WHERE id=?").bind(t,v?"Scheduled":"Assigned",now,v,v?v.slice(0,10):null,now,as[1]).run();return out({ok:true});}
 if(p==="/v1/notifications"&&m==="GET"){const r=await env.DB.prepare("SELECT id,type,title,message,entity_type,entity_id,read_at,created_at FROM notifications WHERE user_id=? ORDER BY created_at DESC LIMIT 100").bind(a.profile.id).all();return out({ok:true,data:r.results||[]});}
 if(p==="/v1/files"&&m==="POST"){if(!["technician","admin"].includes(a.role))return err("Technician/admin access required",403);const key=String(u.searchParams.get("key")||"");if(!key||key.length>300||key.includes("..")||key.startsWith("/"))return err("Invalid file key");const type=req.headers.get("Content-Type")||"";if(!/^(image\/(jpeg|png|webp)|application\/pdf)$/.test(type))return err("Unsupported file type",415);const bytes=await req.arrayBuffer();if(bytes.byteLength>10*1024*1024)return err("File exceeds 10 MB",413);await env.FILES.put(key,bytes,{httpMetadata:{contentType:type},customMetadata:{uploadedBy:a.profile.id}});return out({ok:true,key,size:bytes.byteLength},201);}
 return err("Not found",404);
}
export default {fetch(req,env){return run(req,env).catch(e=>out({ok:false,error:"Internal server error"},500));}};