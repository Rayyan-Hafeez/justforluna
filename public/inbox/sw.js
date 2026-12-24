self.addEventListener('install',event=>event.waitUntil(self.skipWaiting()));
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
self.addEventListener('push',event=>{
 const message=event.data.json();
 event.waitUntil(Promise.all([
  self.registration.showNotification('A little note',{body:message.body,tag:message.id,icon:'/inbox/heart.png'}),
  self.clients.matchAll({type:'window'}).then(list=>list.forEach(client=>client.postMessage('refresh')))
 ]))
});
self.addEventListener('notificationclick',event=>{
 event.notification.close();
 event.waitUntil(self.clients.matchAll({type:'window'}).then(list=>{
  const open=list.find(c=>new URL(c.url).pathname.startsWith('/inbox/'));
  return open?open.focus():self.clients.openWindow('/inbox/');
 }));
});
