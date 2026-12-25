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
async function saveReaction(kind,id,value){
  const name='journal/'+kind+'-'+id+'.json';
  try{
    await (await storage()).put(name,JSON.stringify({kind,value}),{...options,allowOverwrite:false,ttlDays:30});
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
  const result=await (await storage()).list({prefix:'journal/',limit:1000});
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
    if(action==='react'){
      if(Date.now()<releasedAt)return fail(423);
      if(!authorized(req.headers.authorization,cfg.sender))return fail(403);
      if(!['smile','hearts','reply','blush','pact'].includes(kind)||typeof id!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(id))return fail(400);
      const value=cleanValue(kind,req.body.value);
      if(value===null && !['smile','hearts'].includes(kind))return fail(400);
      const first=await saveReaction(kind,id,value);
      if(first)await readDevice().then(sub=>alertDevice(sub,kind,id,cfg)).catch(()=>false);
      return ok();
    }
    if(!authorized(req.headers.authorization,cfg.owner))return fail(403);
    if(action==='status'){
      const [sub,events]=await Promise.all([readDevice(),recent()]);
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
