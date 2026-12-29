'use strict';
const {createHash,timingSafeEqual}=require('node:crypto');
const tracks=['icarrus', 'beani', 'alfaaz', 'baby', 'wildflower', 'thousand', 'watch', 'yours', 'night', 'him', 'ethereal', 'kashish', 'thislove', 'summertime', 'bairan', 'apocalypse','golden','evergreen'];
const mime=['audio/mpeg','audio/mp4','audio/wav','audio/aac','audio/ogg','audio/flac','audio/webm'];
const maxBytes=32*1024*1024;
const opensAt=Date.parse('2027-01-01T00:00:00+05:00');

function authorized(value,digest){
 if(!/^Bearer [\w-]{43}$/.test(value||'')||!/^[0-9a-f]{64}$/.test(digest||''))return false;
 return timingSafeEqual(createHash('sha256').update(value.slice(7)).digest(),Buffer.from(digest,'hex'));
}

module.exports=async function music(req,res){
 res.setHeader('Cache-Control','private, no-store, max-age=0');
 res.setHeader('Vercel-CDN-Cache-Control','no-store');
 res.setHeader('X-Robots-Tag','noindex');
 const fail=status=>res.status(status).json({ok:false});
 if(req.method!=='POST')return fail(405);
 if(req.headers['sec-fetch-site']==='cross-site')return fail(403);
 if(!/^application\/json\b/i.test(req.headers['content-type']||''))return fail(415);
 if(+req.headers['content-length']>1500)return fail(413);
 try{
  const {action,track,contentType}=req.body||{};
  const {sender,owner}=JSON.parse(process.env.ALERT_SETTINGS);
  const admin=authorized(req.headers.authorization,owner);
  if(!admin){
   if(action!=='list'||!authorized(req.headers.authorization,sender))return fail(403);
   if(Date.now()<opensAt)return fail(423);
  }
  if(action==='upload'){
   if(!tracks.includes(track)||!mime.includes(contentType))return fail(400);
   const {generateClientTokenFromReadWriteToken}=await import('@vercel/blob/client');
   const pathname='songs/'+track;
   const token=await generateClientTokenFromReadWriteToken({
    pathname,validUntil:Date.now()+15*60*1000,maximumSizeInBytes:maxBytes,
    addRandomSuffix:false,allowOverwrite:true,cacheControlMaxAge:60,
    allowedContentTypes:[contentType]
   });
   return res.status(200).json({pathname,token});
  }
  if(action!=='list')return fail(400);
  const {list,issueSignedToken,presignUrl}=await import('@vercel/blob');
  const {blobs}=await list({prefix:'songs/',limit:50});
  const items=await Promise.all(tracks.map(async track=>{
   const pathname='songs/'+track;
   if(!blobs.some(file=>file.pathname===pathname&&file.size>0))return null;
   const delegation=await issueSignedToken({pathname,operations:['get'],validUntil:Date.now()+3600000});
   const {presignedUrl}=await presignUrl(delegation,{operation:'get',access:'private',pathname,useCache:false});
   return [track,presignedUrl];
  }));
  return res.status(200).json({tracks:Object.fromEntries(items.filter(Boolean))});
 }catch(e){
  console.error('Music storage unavailable',e.name);
  return fail(503);
 }
};
