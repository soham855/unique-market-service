const GRAPH_API_VERSION="v25.0";
const ISSUE_CHOICES=["Camera offline / image nahi","Picture blur / black","Night vision / IR problem","DVR/NVR recording band","Playback / recording shodhat nahi","Mobile live view problem","Power / cable / network problem","Other camera problem"];
const MAIN_MENU="🔷 *UNIQUE MARKET*\n_CCTV & Security Solutions_\n\nNamaskar! Kashi madat karu?\n\n*1* 🛒 Navin CCTV setup\n*2* 🛠️ Camera repair / service\n*3* 🏢 AMC / maintenance\n*4* ℹ️ Itar mahiti\n\n👉 Fakt *1, 2, 3 kiwa 4* pathva.\n📞 +91 8554887026";
function issueMenu(){return "🛠️ *Camera Service Request*\n\nTumcha problem nivda:\n\n"+ISSUE_CHOICES.map((x,i)=>"*"+(i+1)+"*  "+x).join("\n")+"\n\n👉 Problem cha number pathva.";}
function cameraMenu(){return "📷 *CCTV Setup Quote*\n\nKiti cameras pahijet?\n\n*1*  2 cameras\n*2*  4 cameras\n*3*  8 cameras\n*4*  16 cameras\n*5*  Other\n\n👉 Option number pathva.";}
function confirmation(data,ticketNo){const kind=data.category==="new_setup"?"New CCTV setup":data.category==="repair"?"Camera repair / service":data.category==="amc"?"AMC / maintenance":"Other inquiry";const detail=data.issue?("\n🛠️ Problem: "+data.issue):data.camera_count?("\n📷 Cameras: "+data.camera_count):data.site_name?("\n🏢 Site: "+data.site_name):"";return "✅ *INQUIRY RECEIVED*\n\n🎫 Ticket: *"+ticketNo+"*\nDhanyavad, "+(data.customer_name||"Customer")+"! Tumchi *"+kind+"* request nondavli aahe."+detail+"\n\n📞 Amchi team ya WhatsApp number var contact karel.\nUrgent help: *+91 8554887026*\n\n_— Unique Market CCTV & Security Solutions_";}
function replyMessage(msg){
 return msg.text?.body?.trim() || msg.interactive?.button_reply?.id || msg.interactive?.list_reply?.id || msg.interactive?.button_reply?.title || msg.interactive?.list_reply?.title || msg.button?.text || "";
}
async function send(to,phoneId,token,payload){
 const r=await fetch("https://graph.facebook.com/"+GRAPH_API_VERSION+"/"+encodeURIComponent(phoneId)+"/messages",{method:"POST",headers:{authorization:"Bearer "+token,"content-type":"application/json"},body:JSON.stringify({messaging_product:"whatsapp",recipient_type:"individual",to,...payload})});
 const result=await r.json().catch(async()=>({raw:(await r.text()).slice(0,500)}));
 if(!r.ok)throw new Error("WhatsApp API "+r.status+": "+JSON.stringify(result).slice(0,700));
 return result;
}
async function sendText(to,phoneId,env,text){return send(to,phoneId,env.WA_ACCESS_TOKEN,{type:"text",text:{preview_url:false,body:text}});}
async function sendLocationChoices(to,phoneId,env){
 return send(to,phoneId,env.WA_ACCESS_TOKEN,{type:"interactive",interactive:{type:"button",body:{text:"📍 *Site location*\nAddress type kara kiwa current location share kara."},action:{buttons:[{type:"reply",reply:{id:"loc_manual",title:"Type address"}},{type:"reply",reply:{id:"loc_share",title:"Share location"}}]}}});
}
async function sendLocationRequest(to,phoneId,env){
 return send(to,phoneId,env.WA_ACCESS_TOKEN,{type:"interactive",interactive:{type:"location_request_message",body:{type:"text",text:"📍 Site jawal aslyas *Send location* button daba."},action:{name:"send_location"}}});
}
async function validSignature(request,secret){
 const sig=request.headers.get("x-hub-signature-256")||"";if(!sig.startsWith("sha256="))return false;
 const raw=await request.clone().arrayBuffer(),key=await crypto.subtle.importKey("raw",new TextEncoder().encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
 const digest=new Uint8Array(await crypto.subtle.sign("HMAC",key,raw)),expected="sha256="+Array.from(digest,b=>b.toString(16).padStart(2,"0")).join("");
 let mismatch=sig.length^expected.length;for(let i=0;i<Math.max(sig.length,expected.length);i++)mismatch|=(sig.charCodeAt(i)||0)^(expected.charCodeAt(i)||0);return mismatch===0;
}
async function getSession(env,wa){
 const r=await env.DB.prepare("SELECT state,data_json FROM bot_sessions WHERE wa_id=?").bind(wa).first();
 if(!r)return {state:"",data:{}};
 try{return {state:r.state,data:JSON.parse(r.data_json||"{}")};}catch{return {state:r.state,data:{}};}
}
async function putSession(env,wa,state,data){
 await env.DB.prepare("INSERT INTO bot_sessions(wa_id,state,data_json,updated_at) VALUES(?,?,?,unixepoch()) ON CONFLICT(wa_id) DO UPDATE SET state=excluded.state,data_json=excluded.data_json,updated_at=unixepoch()").bind(wa,state,JSON.stringify(data)).run();
}
async function createLead(env,wa,data){
 const id=crypto.randomUUID(),bytes=crypto.getRandomValues(new Uint8Array(3));
 const suffix=Array.from(bytes,b=>b.toString(16).padStart(2,"0")).join("").toUpperCase();
 const localDate=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Kolkata",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date()).replaceAll("-","");
 const ticketNo="UMWA-"+localDate+"-"+suffix;
 await env.DB.prepare("INSERT INTO whatsapp_leads(id,wa_id,customer_name,category,camera_count,issue,site_name,address_mode,address_text,latitude,longitude,inquiry,status,created_at,ticket_no,media_json) VALUES(?,?,?,?,?,?,?,?,?,?,?,?, 'new',unixepoch(),?,?)")
 .bind(id,wa,data.customer_name||"",data.category||"other",data.camera_count||"",data.issue||"",data.site_name||"",data.address_mode||"",data.address_text||"",data.latitude??null,data.longitude??null,data.inquiry||"",ticketNo,JSON.stringify(data.media||[])).run();
 return ticketNo;
}
function locationPromptData(data){return {...data};}
async function notifyOffice(env,wa,phoneId,data,ticketNo){
 if(!env.LEAD_NOTIFY_TO)return;
 const where=data.address_mode==="current_location"&&data.latitude!=null&&data.longitude!=null?"https://maps.google.com/?q="+data.latitude+","+data.longitude:(data.address_text||"Location not provided");
 const files=(data.media||[]).map(x=>x.type).join(", ")||"None";
 const category=data.category==="new_setup"?"New CCTV setup":data.category==="repair"?"Camera repair/service":data.category==="amc"?"AMC":"Other inquiry";
 const details="🔔 *NEW WHATSAPP INQUIRY*\n🎫 Ticket: *"+ticketNo+"*\n👤 Name: "+(data.customer_name||"Not provided")+"\n📱 Customer: +"+wa+"\n📂 Request: "+category+(data.issue?"\n🛠️ Problem: "+data.issue:"")+(data.camera_count?"\n📷 Cameras: "+data.camera_count:"")+(data.site_name?"\n🏢 Site: "+data.site_name:"")+"\n📍 Location: "+where+"\n📎 Photo/video: "+files+"\n\n_Open the customer chat in Meta Business Suite to view attachments._";
 try{
  const result=await sendText(env.LEAD_NOTIFY_TO,phoneId,env,details);
  await env.DB.prepare("INSERT INTO whatsapp_office_alerts(ticket_no,to_phone,status,error_text,api_message_id,attempted_at) VALUES(?,?,'sent',NULL,?,unixepoch()) ON CONFLICT(ticket_no) DO UPDATE SET to_phone=excluded.to_phone,status='sent',error_text=NULL,api_message_id=excluded.api_message_id,attempted_at=unixepoch()").bind(ticketNo,env.LEAD_NOTIFY_TO,result.messages?.[0]?.id||"").run();
 }catch(err){
  const message=String(err).slice(0,900);
  await env.DB.prepare("INSERT INTO whatsapp_office_alerts(ticket_no,to_phone,status,error_text,api_message_id,attempted_at) VALUES(?,?,'failed',?,NULL,unixepoch()) ON CONFLICT(ticket_no) DO UPDATE SET to_phone=excluded.to_phone,status='failed',error_text=excluded.error_text,api_message_id=NULL,attempted_at=unixepoch()").bind(ticketNo,env.LEAD_NOTIFY_TO,message).run();
  console.error("Office WhatsApp alert failed",message);
 }
}
async function handleOne(env,wa,phoneId,profile,msg){
 let {state,data}=await getSession(env,wa);
 const incoming=replyMessage(msg),norm=incoming.trim().toLowerCase();
 const loc=msg.location;
 if(/^(agent|human|support|staff|help)$/.test(norm)){await sendText(wa,phoneId,env,"👨‍💼 *Human support*\n\nAmchya team sobat bolnyasathi call kara:\n📞 *+91 8554887026*\n\nTumchi inquiry pudhe chalu thevaychi asel tar ithe message kara.");return;}
 const media=msg.image||msg.video;
 if(media){
  if(!state||state==="done"){data={category:"repair",media:[]};state="issue";}
  data.media=data.media||[];
  data.media.push({type:msg.image?"image":"video",media_id:media.id||"",mime_type:media.mime_type||"",caption:media.caption||"",message_id:msg.id});
  await putSession(env,wa,state,data);
  const follow=state==="issue"?issueMenu():state==="customer_name"?"👤 *Customer details*\nPhoto/video milala. Ata tumche purna nav pathva.":state==="issue_details"?"🛠️ Photo/video milala. Ata problem thodkyat sanga.":state==="location_choice"?"📍 Photo/video milala. Ata location cha option nivda.":state==="address"?"📍 Photo/video milala. Ata purna address pathva kiwa share location liha.":state==="location"?"📍 Photo/video milala. Ata WhatsApp madhla *Send location* button daba.":MAIN_MENU;
  if(state==="location_choice")await sendLocationChoices(wa,phoneId,env);else if(state==="location")await sendLocationRequest(wa,phoneId,env);else await sendText(wa,phoneId,env,follow);
  return;
 }
 if(norm==="cancel"||norm==="reset"||norm==="menu"){state="";data={};}
 if(!state||state==="done"){
  data={};state="category";await putSession(env,wa,state,data);await sendText(wa,phoneId,env,MAIN_MENU);return;
 }
 if(state==="category"){
  if(/^(1|setup|new)$/.test(norm)){data.category="new_setup";state="camera_count";await putSession(env,wa,state,data);await sendText(wa,phoneId,env,cameraMenu());return;}
  if(/^(2|repair|service)$/.test(norm)){data.category="repair";state="issue";await putSession(env,wa,state,data);await sendText(wa,phoneId,env,issueMenu());return;}
  if(/^(3|amc|maintenance)$/.test(norm)){data.category="amc";state="site_name";await putSession(env,wa,state,data);await sendText(wa,phoneId,env,"🏢 *AMC details*\nKontya bank, company kiwa society sathi AMC aahe? Nav pathva.");return;}
  if(/^(4|other)$/.test(norm)){data.category="other";state="inquiry";await putSession(env,wa,state,data);await sendText(wa,phoneId,env,"ℹ️ *Tumcha prashna*\nKonti mahiti havi te thodkyat pathva.");return;}
  await sendText(wa,phoneId,env,MAIN_MENU);return;
 }
 if(state==="camera_count"){
  const counts={"1":"2","2":"4","3":"8","4":"16","5":"Other","2 cameras":"2","4 cameras":"4","8 cameras":"8","16 cameras":"16"};
  if(!counts[norm]){await sendText(wa,phoneId,env,cameraMenu());return;}
  data.camera_count=counts[norm];state="customer_name";await putSession(env,wa,state,data);await sendText(wa,phoneId,env,"👤 *Customer details*\nTumche purna nav pathva. Camera/DVR cha photo kiwa video asel tar atta pathvu shakta (optional).");return;
 }
 if(state==="issue"){
  const n=Number(norm);
  if(!Number.isInteger(n)||n<1||n>8){await sendText(wa,phoneId,env,issueMenu());return;}
  data.issue=ISSUE_CHOICES[n-1];
  if(n===8){state="issue_details";await putSession(env,wa,state,data);await sendText(wa,phoneId,env,"🛠️ Ha problem list madhye nasel tar thodkyat describe kara.");return;}
  state="customer_name";await putSession(env,wa,state,data);await sendText(wa,phoneId,env,"👤 *Customer details*\nTumche purna nav pathva. Camera/DVR cha photo kiwa video asel tar atta pathvu shakta (optional).");return;
 }
 if(state==="issue_details"){
  data.issue=data.issue+": "+incoming;state="customer_name";await putSession(env,wa,state,data);await sendText(wa,phoneId,env,"👤 *Customer details*\nTumche purna nav pathva. Camera/DVR cha photo kiwa video asel tar atta pathvu shakta (optional).");return;
 }
 if(state==="site_name"){
  data.site_name=incoming;state="customer_name";await putSession(env,wa,state,data);await sendText(wa,phoneId,env,"👤 *Customer details*\nTumche purna nav pathva. Camera/DVR cha photo kiwa video asel tar atta pathvu shakta (optional).");return;
 }
 if(state==="inquiry"){
  data.inquiry=incoming;state="customer_name";await putSession(env,wa,state,data);await sendText(wa,phoneId,env,"👤 *Customer details*\nTumche purna nav pathva. Camera/DVR cha photo kiwa video asel tar atta pathvu shakta (optional).");return;
 }
 if(state==="customer_name"){
  data.customer_name=incoming||profile||"";state="location_choice";await putSession(env,wa,state,data);await sendLocationChoices(wa,phoneId,env);return;
 }
 if(state==="location_choice"){
  if(norm==="loc_manual"||norm==="type address"||norm==="1"||norm==="manual"){
   data.address_mode="manual";state="address";await putSession(env,wa,state,data);await sendText(wa,phoneId,env,"📍 *Manual address*\nPurna address ani jawalchi landmark message madhye pathva.");return;
  }
  if(norm==="loc_share"||norm==="share location"||norm==="2"||norm==="location"){
   data.address_mode="current_location";state="location";await putSession(env,wa,state,data);await sendLocationRequest(wa,phoneId,env);return;
  }
  await sendLocationChoices(wa,phoneId,env);return;
 }
 if(state==="address"){
  if(/^(loc_share|share location|current location|location|2)$/.test(norm)){data.address_mode="current_location";state="location";await putSession(env,wa,state,data);await sendLocationRequest(wa,phoneId,env);return;}
  if(/^(loc_manual|type address|manual address)$/.test(norm)){data.address_mode="manual";await putSession(env,wa,state,data);await sendText(wa,phoneId,env,"📍 *Manual address*\nPurna address ani jawalchi landmark message madhye pathva.");return;}
  if(loc){data.address_mode="current_location";data.latitude=loc.latitude;data.longitude=loc.longitude;data.address_text=loc.address||loc.name||"";}
  else{data.address_mode="manual";data.address_text=incoming;}
  const ticketNo=await createLead(env,wa,data);await putSession(env,wa,"done",{});await notifyOffice(env,wa,phoneId,data,ticketNo);await sendText(wa,phoneId,env,confirmation(data,ticketNo));return;
 }
 if(state==="location"){
  if(/^(loc_share|share location|current location|location|2|send location|send_location)$/.test(norm)){await sendLocationRequest(wa,phoneId,env);return;}
  if(/^(loc_manual|type address|manual address|1)$/.test(norm)){data.address_mode="manual";state="address";await putSession(env,wa,state,data);await sendText(wa,phoneId,env,"📍 *Manual address*\\nPurna address ani jawalchi landmark message madhye pathva.");return;}
  if(loc&&Number.isFinite(Number(loc.latitude))&&Number.isFinite(Number(loc.longitude))){data.latitude=Number(loc.latitude);data.longitude=Number(loc.longitude);data.address_text=loc.address||loc.name||"";data.address_mode="current_location";}
  else if(incoming){data.address_mode="manual";data.address_text=incoming;}
  else{await sendLocationRequest(wa,phoneId,env);return;}
  const ticketNo=await createLead(env,wa,data);await putSession(env,wa,"done",{});await notifyOffice(env,wa,phoneId,data,ticketNo);await sendText(wa,phoneId,env,confirmation(data,ticketNo));return;
 }
 await putSession(env,wa,"category",{});await sendText(wa,phoneId,env,MAIN_MENU);
}
async function handleEvents(event,env){
 if(event.object!=="whatsapp_business_account")return;
 for(const entry of event.entry||[])for(const change of entry.changes||[]){
  const value=change.value||{},phoneId=value.metadata?.phone_number_id;if(!phoneId)continue;
  const profile=value.contacts?.[0]?.profile?.name||"";
  for(const delivery of value.statuses||[]){
   if(!delivery.id)continue;
   const detail=delivery.errors?.length?JSON.stringify(delivery.errors).slice(0,900):null;
   await env.DB.prepare("UPDATE whatsapp_office_alerts SET status=?,error_text=CASE WHEN ? IS NOT NULL THEN ? ELSE error_text END,attempted_at=unixepoch() WHERE api_message_id=?")
    .bind(delivery.status||"unknown",detail,detail,delivery.id).run();
  }
  for(const msg of value.messages||[]){
   if(!msg.from||!msg.id)continue;
   const reserve=await env.DB.prepare("INSERT OR IGNORE INTO webhook_events(message_id,received_at,status) VALUES(?,unixepoch(),'processing')").bind(msg.id).run();
   if(!reserve.meta||reserve.meta.changes!==1)continue;
   try{await handleOne(env,msg.from,phoneId,profile,msg);await env.DB.prepare("UPDATE webhook_events SET status='sent' WHERE message_id=?").bind(msg.id).run();}
   catch(err){await env.DB.prepare("DELETE FROM webhook_events WHERE message_id=? AND status='processing'").bind(msg.id).run();throw err;}
  }
 }
}
export default {async fetch(request,env){
 const url=new URL(request.url);
 if(request.method==="GET"){
  const mode=url.searchParams.get("hub.mode"),token=url.searchParams.get("hub.verify_token"),challenge=url.searchParams.get("hub.challenge");
  if(mode==="subscribe"&&token&&env.META_VERIFY_TOKEN&&token===env.META_VERIFY_TOKEN&&challenge)return new Response(challenge,{status:200,headers:{"content-type":"text/plain; charset=utf-8"}});
  return new Response("Webhook verification failed",{status:403});
 }
 if(request.method==="POST"){
  if(!env.META_APP_SECRET||!env.WA_ACCESS_TOKEN||!env.DB)return new Response("Webhook secrets or D1 binding missing",{status:503});
  if(!await validSignature(request,env.META_APP_SECRET))return new Response("Invalid signature",{status:401});
  const event=await request.json().catch(()=>null);if(!event)return new Response("Invalid JSON",{status:400});
  try{await handleEvents(event,env);return new Response("EVENT_RECEIVED",{status:200});}
  catch(err){console.error("Webhook processing failed",String(err));return new Response("Webhook processing failed",{status:500});}
 }
 return new Response("Method not allowed",{status:405,headers:{allow:"GET, POST"}});
}};