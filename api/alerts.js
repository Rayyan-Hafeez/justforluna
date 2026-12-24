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
async function saveReaction(kind,id){
  const name='journal/'+kind+'-'+id+'.json';
  try{
    await (await storage()).put(name,JSON.stringify({kind}),{...options,allowOverwrite:false,ttlDays:30});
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
  return result.blobs.filter(x=>/^journal\/(smile|hearts)-/.test(x.pathname))
    .map(x=>({kind:x.pathname.startsWith('journal/smile-')?'smile':'hearts',time:+new Date(x.uploadedAt)}))
    .sort((a,b)=>b.time-a.time).slice(0,30);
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
  if(+req.headers['content-length']>5000)return fail(413);
  try{
    const cfg=JSON.parse(process.env.ALERT_SETTINGS);
    const {action,id,kind,subscription}=req.body||{};
    if(action==='react'){
      if(Date.now()<releasedAt)return fail(423);
      if(!authorized(req.headers.authorization,cfg.sender))return fail(403);
      if(!['smile','hearts'].includes(kind)||typeof id!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(id))return fail(400);
      const first=await saveReaction(kind,id);
      if(first)await readDevice().then(sub=>alertDevice(sub,kind,id,cfg)).catch(()=>false);
      return ok();
    }
    if(!authorized(req.headers.authorization,cfg.owner))return fail(403);
    if(action==='status'){
      const [sub,events]=await Promise.all([readDevice(),recent()]);
      return ok({connected:!!sub,events,publicKey:cfg.publicKey,opensAt:releasedAt,configured:!!JSON.parse(process.env.JOURNAL_BOX).content});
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
