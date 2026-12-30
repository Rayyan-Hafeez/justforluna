'use strict';
const crypto = require('node:crypto');
const storage = () => import('@vercel/blob');
const notifications = () => import('web-push');
const releasedAt = Date.parse('2027-01-01T00:00:00+05:00');
const device = 'private/receiver.json';
const options = {access:'private',addRandomSuffix:false,contentType:'application/json'};
const reactions = {
  smile: '“I’m smiling” ♡',
  hearts: '“More hearts” ♥',
  reply: 'You have a new reply. ♡',
  blush: 'A little answer is waiting for you. ♡',
  pact: 'Your 2027 pact has been signed. ♡',
  test: 'Your notifications are working. ♡'
};
const safeHosts = new Set(['fcm.googleapis.com','updates.push.services.mozilla.com','web.push.apple.com','push.services.mozilla.com','push.apple.com']);
function valid(subscription) {
  try {
    const url=new URL(subscription.endpoint);
    const keys=subscription.keys;
    return subscription.endpoint.length<2200 && url.protocol==='https:' && !url.username && !url.password && !url.port &&
      (safeHosts.has(url.hostname)||url.hostname.endsWith('.notify.windows.com')||url.hostname.endsWith('.push.apple.com')) &&
      /^[A-Za-z0-9_-]{87}={0,2}$/.test(keys.p256dh) && /^[A-Za-z0-9_-]{22}={0,2}$/.test(keys.auth);
  } catch { return false; }
}
function authorized(header, digest){
  if(!/^Bearer [A-Za-z0-9_-]{43}$/.test(header||'')|| !/^[0-9a-f]{64}$/.test(digest||''))return false;
  return crypto.timingSafeEqual(crypto.createHash('sha256').update(header.slice(7)).digest(),Buffer.from(digest,'hex'));
}
async function readDevice(){
  const record=await (await storage()).get(device,{access:'private',useCache:false});
  if(!record)return null;
  const sub=await new Response(record.stream).json();
  return valid(sub)?sub:null;
}
async function alertDevice(sub,kind,id,cfg){
  if(!sub)return false;
  try{
    await (await notifications()).sendNotification(sub,JSON.stringify({body:reactions[kind],id}),{
      vapidDetails:{subject:'https://justforluna.vercel.app/',publicKey:cfg.publicKey,privateKey:cfg.privateKey},
      TTL:86400,urgency:'high',timeout:6500
    });
    return true;
  }catch{return false}
}
function cleanValue(kind,value){
  if(kind==='reply' && typeof value==='string' && value.trim() && value.length<=800)return value.trim();
  if(kind==='blush' && [0,1,2].includes(value))return value;
  if(kind==='pact' && typeof value==='string' && value.length<60000 &&
      /^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]+=*$/.test(value)){
    const image=Buffer.from(value.split(',')[1],'base64');
    if(image.length>40 && image.readUInt32BE(16)===480 && image.readUInt32BE(20)===160)return value;
  }
  return null;
}
function pactTerms(terms){
 if(!Array.isArray(terms)||terms.length!==4||!terms.every(line=>typeof line==='string'&&line.trim()&&line.length<=160))return null;
 return terms.map(s=>s.trim());
}
async function saveReaction(kind,id,value,terms){
  const name='journal/'+kind+'-'+id+'.json';
  try{
    await (await storage()).put(name,JSON.stringify({kind,value,terms}),{...options,allowOverwrite:false,ttlDays:30});
    return true;
  }catch(error){
    // A retry of the same tap reuses the original ID.
    const record=await (await storage()).get(name,{access:'private',useCache:false});
    if(!record)throw error;
    await record.stream?.cancel();
    return false;
  }
}
async function recent() {
  const records=await storage(),result={blobs:[]};
  let cursor;
  do{
    const batch=await records.list({prefix:'journal/',limit:1000,...(cursor?{cursor}:{})});
    result.blobs.push(...batch.blobs);
    cursor=batch.hasMore?batch.cursor:null;
  }while(cursor);
  const sorted=result.blobs.filter(x=>/^journal\/(smile|hearts|reply|blush|pact)-/.test(x.pathname))
    .map(x=>({kind:x.pathname.slice(8).split('-')[0],time:+new Date(x.uploadedAt),path:x.pathname}))
    .sort((a,b)=>b.time-a.time);
  const quick=e=>e.kind==='smile'||e.kind==='hearts';
  const taps=sorted.filter(quick).slice(0,30).map(({kind,time})=>({kind,time}));
  const notes=sorted.filter(e=>!quick(e)).slice(0,30);
  const db=await storage();
  for(let i=0;i<notes.length;i+=5){
    const batch=await Promise.all(notes.slice(i,i+5).map(async ({kind,time,path})=>{
      const record=await db.get(path,{access:'private',useCache:false});
      if(!record)return null;
      const value=cleanValue(kind,(await new Response(record.stream).json()).value);
      return value===null?null:{kind,time,value};
    }));
    taps.push(...batch.filter(Boolean));
  }
  return taps.sort((a,b)=>b.time-a.time);
}

// Activity carries only fixed codes. No user input, message text, IP or device ID.
const validEvents=new Set(["page_hello","page_question","page_lucky","page_tease","page_deny","page_guilty","page_notes","page_secret","page_poem","page_fold","page_blush","page_compliments","page_thanks","page_myrule","page_pinksky","page_coldcoffee","page_quietseat","page_finale","page_sunquote","page_honestpage","page_aprayer","page_threemonths","page_jar","page_pact","page_scratchpage","page_wish","page_midnight","page_envelope","page_letter2","page_end","page_little","page_more","page_beside","page_flutter","page_queries","page_embrace","page_drafts","page_firstdate","page_clinic","page_lunar","page_interview","page_emergency","page_future","page_shelter","page_brave","play_piano","pause_piano","end_piano","play_icarrus","pause_icarrus","end_icarrus","play_beani","pause_beani","end_beani","play_alfaaz","pause_alfaaz","end_alfaaz","play_baby","pause_baby","end_baby","play_wildflower","pause_wildflower","end_wildflower","play_thousand","pause_thousand","end_thousand","play_watch","pause_watch","end_watch","play_yours","pause_yours","end_yours","play_night","pause_night","end_night","play_him","pause_him","end_him","play_ethereal","pause_ethereal","end_ethereal","play_kashish","pause_kashish","end_kashish","play_thislove","pause_thislove","end_thislove","play_summertime","pause_summertime","end_summertime","play_bairan","pause_bairan","end_bairan","play_golden","pause_golden","end_golden","play_evergreen","pause_evergreen","end_evergreen","play_apocalypse","pause_apocalypse","end_apocalypse","start","back","lock","menu","close","count","skip","replay","sunset","flap","folded","another","scratch_start","scratch","scratch_tap","butterfly","hug","moon","question","redo","last","alarm","unfold","choice","blushing","nextcard","prevcard","returning","reveal","star_1","star_2","star_3","star_4","star_5","heart_1","heart_2","heart_3","heart_4","heart_5","heart_6","heart_7","heart_8","heart_9","heart_10","heart_11","heart_12","heart_13","heart_14","heart_15","heart_16","heart_17","heart_18","heart_19","heart_20","heart_21","heart_22","heart_23","heart_24","heart_25","heart_26","heart_27","heart_28","heart_29","heart_30","heart_31","note_1","note_2","note_3","page_pretend","page_inklive","page_littletruths","page_throughmyeyes","page_savedpage","page_pockets","page_pulse","page_forehead","page_notice","page_confide","page_constellation","page_futurepage","page_openwhen","page_timeline3","page_flowers","page_promises","page_midnighthug","page_ourwish","page_lifetime","page_glimpse","page_lovelex","page_secretink","page_rosy","page_holdtime","page_somedays","page_lovekeys","page_ourorbit","page_goldband","page_infinityg","page_lastwish","bookmark_resume","bookmark_restart","ink_replay","ink_show","candle_on","candle_off","dua_visible","postcard_visible","ending_visible","postcard_request","coffee_answer","pulse_touch","forehead_touch","midnighthug_touch","constellation_star","orbit_star","time_stop","time_resume","box_open","box_close","word_prev","word_next","rosy_next","rosy_response","love_next","love_prev","infinity_auto","infinity_done","secretink_start","secretink_reveal","secretink_button","slip_1_open","slip_2_open","slip_3_open","slip_4_open","slip_5_open","truth_1_open","truth_2_open","truth_3_open","fold_confide_1_open","fold_futurepage_1_open","fold_openwhen_1_open","fold_openwhen_2_open","fold_openwhen_3_open","fold_openwhen_4_open","fold_openwhen_5_open","fold_timeline3_1_open","fold_timeline3_2_open","fold_timeline3_3_open","fold_promises_1_open","fold_promises_2_open","fold_promises_3_open","fold_finale_1_open","slip_1_close","slip_2_close","slip_3_close","slip_4_close","slip_5_close","truth_1_close","truth_2_close","truth_3_close","fold_confide_1_close","fold_futurepage_1_close","fold_openwhen_1_close","fold_openwhen_2_close","fold_openwhen_3_close","fold_openwhen_4_close","fold_openwhen_5_close","fold_timeline3_1_close","fold_timeline3_2_close","fold_timeline3_3_close","fold_promises_1_close","fold_promises_2_close","fold_promises_3_close","fold_finale_1_close","notice_pick_1","flowers_pick_1","notice_pick_2","flowers_pick_2","notice_pick_3","flowers_pick_3","go_hello","go_question","go_lucky","go_tease","go_deny","go_guilty","go_notes","go_secret","go_poem","go_fold","go_blush","go_compliments","go_thanks","go_myrule","go_pinksky","go_coldcoffee","go_quietseat","go_finale","go_sunquote","go_honestpage","go_aprayer","go_threemonths","go_jar","go_pact","go_scratchpage","go_wish","go_midnight","go_envelope","go_letter2","go_end","go_little","go_more","go_beside","go_flutter","go_queries","go_embrace","go_drafts","go_firstdate","go_clinic","go_lunar","go_interview","go_emergency","go_future","go_shelter","go_brave","song_piano","song_icarrus","song_beani","song_alfaaz","song_baby","song_wildflower","song_thousand","song_watch","song_yours","song_night","song_him","song_ethereal","song_kashish","song_thislove","song_summertime","song_bairan","song_golden","song_evergreen","song_apocalypse","go_pretend","go_inklive","go_littletruths","go_throughmyeyes","go_savedpage","go_pockets","go_pulse","go_forehead","go_notice","go_confide","go_constellation","go_futurepage","go_openwhen","go_timeline3","go_flowers","go_promises","go_midnighthug","go_ourwish","go_lifetime","go_glimpse","go_lovelex","go_secretink","go_rosy","go_holdtime","go_somedays","go_lovekeys","go_ourorbit","go_goldband","go_infinityg","go_lastwish","paper_tap","press_smile","press_hearts","press_send_pact","press_send_reply","press_send_blush","signature_start","signature_again","signature_erase","scratch_stroke","scratch_half","music_play","music_pause","follow_press","retry_press","plan_toggle","hug_release","infinity_trace","secretink_stroke","wish_preview","swipe_next","swipe_prev","star_point_1","star_point_2","star_point_3","star_point_4","star_point_5","star_point_6","orbit_point_1","question_1","orbit_point_2","question_2","orbit_point_3","question_3","orbit_point_4","question_4","orbit_point_5","question_5"]);
const uidPattern=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
function validSource(value){
 return typeof value==='string'&&(value==='journal'||validEvents.has('page_'+value));
}
async function recordEvent(id,code,at,source) {
 // Keep retries idempotent. Older clients can still send and read the original format.
 const stamp=at===undefined?'':at+'-'+source+'-';
 const name='journal/action-'+code+'-'+stamp+id+'.json';
 const db=await storage();
 try{await db.put(name,'{}',{...options,allowOverwrite:false,ttlDays:30})}
 catch(err){
  const rec=await db.get(name,{access:'private',useCache:false});
  if(!rec)throw err;
  await rec.stream?.cancel();
 }
}
async function historyPage(after) {
 const db=await storage(), since=Date.now()-30*86400000, rows=[];
 let cursor;
 do {
  const group=await db.list({prefix:'journal/',limit:1000,...(cursor?{cursor}:{})});
  for(const item of group.blobs){
   const found=/^journal\/(?:(action)-([a-z0-9_]+)(?:-(\d{13})-([a-z0-9_]+))?|(smile|hearts|reply|blush|pact))-([a-f0-9-]+)\.json$/i.exec(item.pathname);
   if(!found||!uidPattern.test(found[6])||(found[1]&&!validEvents.has(found[2]))||(found[4]&&!validSource(found[4])))continue;
   const receivedAt=+new Date(item.uploadedAt);
   if(!Number.isFinite(receivedAt)||receivedAt<since)continue;
   // Use receipt time if the phone clock drifted or the network stalled.
   const at=Number(found[3]), timed=!!found[3]&&Math.abs(receivedAt-at)<300000;
   const time=timed?at:receivedAt;
   if(!Number.isFinite(time)||time<since)continue;
   const key=item.pathname.slice(8,-5);
   if(after&&(time>after.time||(time===after.time&&key>=after.key)))continue;
   rows.push({kind:found[1]||found[5],code:found[2],key,time,source:found[4],receivedAt,timed});
  }
  cursor=group.hasMore?group.cursor:null;
 }while(cursor);
 rows.sort((a,b)=>b.time-a.time||(a.key<b.key?1:a.key>b.key?-1:0));
 const events=rows.slice(0,40);
 const tail=events.at(-1);
 for(let i=0;i<events.length;i+=6){
  await Promise.all(events.slice(i,i+6).map(async e=>{
   if(!['reply','pact','blush'].includes(e.kind))return;
   const record=await db.get('journal/'+e.key+'.json',{access:'private',useCache:false});
   if(!record){e.missing=true;return}
   const saved=await new Response(record.stream).json();
   e.value=cleanValue(e.kind,saved.value);
   if(e.kind==='pact')e.terms=pactTerms(saved.terms);
   if(e.value===null)e.missing=true;
  }));
 }
 return {events:events.filter(e=>!e.missing),after:rows.length>events.length?{time:tail.time,key:tail.key}:null};
}

module.exports=async function(req,res){
  res.setHeader('Cache-Control','private, no-store, max-age=0');
  res.setHeader('Vercel-CDN-Cache-Control','no-store');
  res.setHeader('X-Robots-Tag','noindex');
  const fail=code=>res.status(code).json({ok:false});
  const ok=(data={})=>res.status(200).json({ok:true,...data});
  if(req.method!=='POST')return fail(405);
  if(req.headers['sec-fetch-site']==='cross-site')return fail(403);
  if(!/^application\/json\b/i.test(req.headers['content-type']||''))return fail(415);
  if(+req.headers['content-length']>65536)return fail(413);
  try{
    const cfg=JSON.parse(process.env.ALERT_SETTINGS);
    const {action,id,kind,subscription}=req.body||{};
    if(action==='activity'){
      if(Date.now()<releasedAt)return fail(423);
      if(!authorized(req.headers.authorization,cfg.sender))return fail(403);
      if(req.body.consent!==true||typeof id!=='string'||!uidPattern.test(id)||!validEvents.has(req.body.code)||Object.keys(req.body).some(k=>!['action','code','id','consent','at','source'].includes(k)))return fail(400);
      const {at,source}=req.body;
      if((at!==undefined||source!==undefined)&&(!validSource(source)||!Number.isSafeInteger(at)||at<1000000000000||at>9999999999999))return fail(400);
      await recordEvent(id,req.body.code,at,source);
      return ok();
    }
    if(action==='react'){
      if(Date.now()<releasedAt)return fail(423);
      if(!authorized(req.headers.authorization,cfg.sender))return fail(403);
      if(!['smile','hearts','reply','blush','pact'].includes(kind)||typeof id!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(id))return fail(400);
      const value=cleanValue(kind,req.body.value);
      if(value===null && !['smile','hearts'].includes(kind))return fail(400);
      const terms=kind==='pact'?pactTerms(req.body.terms):undefined;
      if(kind==='pact'&&req.body.terms!==undefined&&!terms)return fail(400);
      const first=await saveReaction(kind,id,value,terms);
      if(first)await readDevice().then(sub=>alertDevice(sub,kind,id,cfg)).catch(()=>false);
      return ok();
    }
    if(!authorized(req.headers.authorization,cfg.owner))return fail(403);
    if(action==='history'){
      const after=req.body.after;
      if(after!=null&&(!Number.isSafeInteger(after.time)||typeof after.key!=='string'||!/^[a-z0-9_-]{1,160}$/.test(after.key)))return fail(400);
      return ok(await historyPage(after));
    }
    if(action==='status'){
      const [sub,events]=await Promise.all([readDevice(),req.body.summaryOnly===true?[]:recent()]);
      return ok({connected:!!sub,events,journalDigest:crypto.createHash('sha256').update(process.env.JOURNAL_BOX).digest('hex'),publicKey:cfg.publicKey,opensAt:releasedAt,configured:!!JSON.parse(process.env.JOURNAL_BOX).content});
    }
    if(action==='subscribe'){
      if(!valid(subscription))return fail(400);
      const sub={endpoint:subscription.endpoint,keys:{p256dh:subscription.keys.p256dh,auth:subscription.keys.auth}};
      await (await storage()).put(device,JSON.stringify(sub),{...options,allowOverwrite:true});
      return ok({test:await alertDevice(sub,'test',crypto.randomUUID(),cfg)});
    }
    if(action==='unsubscribe'){
      await (await storage()).del(device);return ok();
    }
    if(action==='test')return ok({test:await alertDevice(await readDevice(),'test',crypto.randomUUID(),cfg)});
    return fail(400);
  }catch{return fail(503)}
};
