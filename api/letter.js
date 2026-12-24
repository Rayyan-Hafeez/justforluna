const opensAt = Date.parse("2027-01-01T00:00:00+05:00");

module.exports = function(req,res) {
  res.setHeader('Cache-Control','private, no-store, max-age=0, must-revalidate');
  res.setHeader('Vercel-CDN-Cache-Control','no-store');
  res.setHeader('X-Robots-Tag','noindex');
  if(req.method!=='GET')return res.status(405).end();
  const now = Date.now();
  if(now < opensAt)return res.status(200).json({now,opensAt});
  try{
    const box = JSON.parse(process.env.JOURNAL_BOX);
    if(!box?.content)throw Error();
    return res.status(200).json({now,opensAt,box});
  }catch{return res.status(503).json({error:'Try again shortly.'})}
};
