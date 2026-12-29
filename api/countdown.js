const opensAt=Date.parse('2027-01-01T00:00:00+05:00');
module.exports=async function countdown(req,res){
 res.setHeader('Cache-Control','private, no-store');
 res.setHeader('X-Robots-Tag','noindex');
 if(req.method!=='GET')return res.status(405).end();
 if(req.headers['sec-fetch-site']==='cross-site'||Date.now()>=opensAt)return res.status(403).end();
 try{
  const {issueSignedToken,presignUrl}=await import('@vercel/blob');
  const pathname='songs/golden';
  const token=await issueSignedToken({pathname,operations:['get'],validUntil:Date.now()+3600000});
  const {presignedUrl}=await presignUrl(token,{operation:'get',access:'private',pathname,useCache:false});
  const range=req.headers.range;
  if(range&&!/^bytes=\d*-\d*$/.test(range))return res.status(416).end();
  const audio=await fetch(presignedUrl,{headers:range?{Range:range}:{}});
  if(!audio.ok)return res.status(audio.status===416?416:503).end();
  const data=Buffer.from(await audio.arrayBuffer());
  res.setHeader('Content-Type','audio/mpeg');
  res.setHeader('Accept-Ranges','bytes');
  res.setHeader('Content-Length',data.length);
  if(audio.headers.has('content-range'))res.setHeader('Content-Range',audio.headers.get('content-range'));
  return res.status(audio.status).end(data);
 }catch{return res.status(503).end()}
};
