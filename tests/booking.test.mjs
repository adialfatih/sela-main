import test from 'node:test';
import {createHmac} from 'node:crypto';
import assert from 'node:assert/strict';
import { app,connect } from '../server/local.mjs';

async function fixture(demo=false){
  const DB=connect(':memory:');
  const env={DB,BOOKING_DEMO:demo?'1':'0',WA_NUMBER:'6281234567890',WA_WEBHOOK_KEY:'wa-key',PAYMENT_WEBHOOK_KEY:'pay-key',PAYMENT_INSTRUCTIONS:'Transfer sesuai tagihan.',ADMIN_KEY:'admin-key'};
  async function call(path,body,token,overrides={}){
    const headers=token?{Authorization:'Bearer '+token}:{};
    if(path==='webhooks/whatsapp' && token==='wa-key'){
      body={sender:'hava',...body};
      const ts=String(Math.floor(Date.now()/1000));
      headers['X-Sela-Timestamp']=ts;
      headers['X-Sela-Signature']='sha256='+createHmac('sha256',token).update(ts+'.'+JSON.stringify(body)).digest('hex');
      delete headers.Authorization;
    }
    const request = new Request('http://booking.test/api/'+path,{
      method:body?'POST':'GET',headers:{...headers,...overrides},...(body&&{body:JSON.stringify(body)})
    });
    const res=await app(request,env);
    return {status:res.status,data:await res.json()};
  }
  const catalog=await call('catalog');
  assert.equal(catalog.data.courts.length,4);
  const day=new Date(Date.now()+2*86400000).toISOString().slice(0,10);
  const form={day,court:'voli-1',start:600,end:660,name:'Contoh',phone:'081234567890'};
  // Another customer: one active booking per play date per number/device.
  let n=0;const who=()=>({phone:'0813'+(10000000+ ++n)});
  return {DB,call,form,env,who};
}
test('Permintaan bertabrakan, unit independen, akhir interval, batas durasi, privasi',async t=>{
  const {call,form,DB,who}=await fixture();t.after(()=>DB.close());
  const parallel=await Promise.all([call('bookings',form),call('bookings',{...form,start:630,end:690})]);
  assert.deepEqual(parallel.map(r=>r.status).sort(),[201,409]);
  const booked=parallel.find(r=>r.status===201).data;
  assert.equal((await call('bookings',{...form,court:'voli-2',...who()})).status,201);
  assert.equal((await call('bookings',{...form,start:booked.end,end:booked.end+240,...who()})).status,201);
  assert.equal((await call('bookings',{...form,start:900,end:1170,...who()})).status,400);
  const schedule=await call('schedule?court=voli-1&day='+form.day);
  assert.deepEqual(Object.keys(schedule.data[0]).sort(),['end','start','status']);
  assert.equal(schedule.data[0].status,'held');
});
test('Verifikasi pengirim, otorisasi, pembayaran idempoten, isolasi mode demo',async t=>{
  const {call,form,DB}=await fixture();t.after(()=>DB.close());
  const b=(await call('bookings',form)).data;
  const wa={from:form.phone,text:b.otp};let pay={id:b.id,amount:b.amount,reference:'bank01',status:'paid'};
  assert.equal((await call('webhooks/whatsapp',wa)).status,403);
  assert.equal((await call('webhooks/whatsapp',{...wa,sender:'sirumah'},'wa-key')).status,403);
  assert.equal((await call('webhooks/whatsapp',wa,'wa-key',{'X-Sela-Signature':'sha256='+'0'.repeat(64)})).status,403);
  assert.equal((await call('webhooks/whatsapp',wa,'wa-key',{'X-Sela-Timestamp':'1000000000'})).status,403);
  assert.equal((await call('demo/whatsapp',{},b.token)).status,403);
  assert.equal((await call('webhooks/whatsapp',{...wa,from:'081299990000'},'wa-key')).status,404);
  assert.equal((await call('webhooks/payment',pay,'pay-key')).status,409);
  assert.equal((await call('webhooks/whatsapp',wa,'wa-key')).status,200);
  const verified=(await call('booking',undefined,b.token)).data;
  assert.equal(verified.state,'payment');
  assert.ok(verified.code>=1 && verified.code<=999 && verified.amount===verified.price+verified.code && verified.price===75000);
  pay={...pay,amount:verified.amount};
  assert.equal((await call('webhooks/whatsapp',wa,'wa-key')).status,200);
  assert.equal((await call('booking',undefined,b.token)).data.expires,verified.expires);
  assert.equal((await call('webhooks/payment',{...pay,amount:1},'pay-key')).status,400);
  assert.equal((await call('webhooks/payment',pay,'pay-key')).status,200);
  assert.equal((await call('webhooks/payment',pay,'pay-key')).status,200);
  assert.equal((await call('booking',undefined,b.token)).data.state,'booked');
  assert.equal((await call('schedule?court=voli-1&day='+form.day)).data[0].status,'booked');
});
test('Kedaluwarsa melepas slot, pembayaran terlambat tidak menimpa pemesan berikutnya',async t=>{
  const {call,form,DB}=await fixture();t.after(()=>DB.close());
  const b=(await call('bookings',form)).data;
  await call('webhooks/whatsapp',{from:form.phone,text:b.otp},'wa-key');
  const {amount}=(await call('booking',undefined,b.token)).data;
  DB.prepare('UPDATE bookings SET expires=1 WHERE id=?').bind(b.id).run();
  assert.equal((await call('booking',undefined,b.token)).data.state,'expired');
  assert.equal((await call('bookings',form)).status,201);
  assert.equal((await call('webhooks/payment',{id:b.id,status:'paid',amount,reference:'late'},'pay-key')).status,409);
});
test('Admin dapat membuka kategori cadangan dan menambah beberapa unit, demo sampai selesai',async t=>{
  const {call,form,DB}=await fixture(true);t.after(()=>DB.close());
  const court={sport:'basket',name:'Basket-1',rate:80000};
  assert.equal((await call('admin/courts',court)).status,403);
  assert.equal((await call('admin/courts',court,'admin-key')).status,201);
  assert.equal((await call('admin/courts',court,'admin-key')).status,409);
  assert.equal((await call('admin/courts',{...court,name:'Basket-2'},'admin-key')).status,201);
  const b=(await call('bookings',form)).data;
  assert.equal((await call('demo/whatsapp',{},b.token)).data.state,'payment');
  assert.equal((await call('demo/payment',{},b.token)).data.state,'booked');
});

function nextMonday() {
  const date=new Date(Date.now()+7*86400000);
  date.setUTCDate(date.getUTCDate() + (8-date.getUTCDay())%7);
  return date.toISOString().slice(0,10);
}
function after(day,n) { return new Date(Date.parse(day)+n*86400000).toISOString().slice(0,10); }

test('Admin mengedit unit dan membuka kembali unit nonaktif dengan riwayat serta harga booking terjaga',async t=>{
  const {DB,call,form,who}=await fixture(true);t.after(()=>DB.close());
  const booked=(await call('bookings',form)).data;
  const changes={id:form.court,name:'Voli Utama',sport:'voli',rate:90000,active:false};
  assert.equal((await call('admin/manage')).status,403);
  assert.equal((await call('admin/courts/update',changes)).status,403);
  assert.equal((await call('admin/courts/update',changes,'admin-key')).status,200);
  assert.equal((await call('catalog')).data.courts.some(c=>c.id===form.court),false);
  const unit=(await call('admin/manage',undefined,'admin-key')).data.courts.find(c=>c.id===form.court);
  assert.equal(unit.active,0);assert.equal(unit.name,changes.name);
  assert.equal((await call('schedule?court='+form.court+'&day='+form.day)).status,404);
  assert.equal((await call('bookings',{...form,start:660,end:720})).status,409);
  const receipt=(await call('demo/whatsapp',{},booked.token)).data;
  assert.equal(receipt.courtName,changes.name);assert.equal(receipt.price,75000);
  assert.equal((await call('demo/payment',{},booked.token)).data.state,'booked');
  assert.equal((await call('admin/courts/update',{...changes,active:true},'admin-key')).status,200);
  assert.equal((await call('bookings',{...form,start:660,end:720,...who()})).data.amount,90000);
});

test('Blok Senin Rabu Kamis hanya berlaku pada unit dan rentang tanggal terpilih',async t=>{
  const {DB,call,form,env,who}=await fixture();t.after(()=>DB.close());
  env.BOOKING_DAYS='30';
  const monday=nextMonday();
  const rule={court:form.court,start:600,end:660,firstDay:monday,lastDay:after(monday,10),weekly:true,weekdays:[1,3,4]};
  assert.equal((await call('admin/blocks',rule)).status,403);
  assert.equal((await call('admin/blocks',rule,'admin-key')).status,201);
  for(const n of [0,1,2,3,4,5,6,7,8,9,10,14]){
    const occupied=[0,2,3,7,9,10].includes(n);
    const date=after(monday,n);
    const schedule=await call('schedule?court='+rule.court+'&day='+date);
    assert.deepEqual(schedule.data,occupied?[{start:600,end:660,status:'blocked'}]:[]);
    assert.equal((await call('bookings',{...form,day:date,...who()})).status,occupied?409:201);
  }
  assert.equal((await call('bookings',{...form,day:monday,start:660,end:720,...who()})).status,201);
  assert.equal((await call('bookings',{...form,day:monday,court:'voli-2',...who()})).status,201);
  const [saved]=(await call('admin/manage',undefined,'admin-key')).data.blocks;
  assert.equal((await call('admin/blocks/remove',{id:saved.id})).status,403);
  assert.equal((await call('admin/blocks/remove',{id:saved.id},'admin-key')).status,200);
  assert.equal((await call('bookings',{...form,day:monday,...who()})).status,201);
});
test('Konflik booking dan blok diperiksa juga ketika membuat jadwal mingguan tanpa batas akhir',async t=>{
  const {DB,call,form,env}=await fixture();t.after(()=>DB.close());
  env.BOOKING_DAYS='120';
  const monday=nextMonday();
  const base={court:form.court,start:540,end:900,firstDay:monday,weekly:true,weekdays:[1,3,4]};
  const reserve=rule=>call('admin/blocks',{...base,...rule},'admin-key');
  const booked=(await call('bookings',{...form,day:after(monday,70)})).data;
  assert.equal((await reserve({})).status,409);
  DB.prepare('UPDATE bookings SET expires=0 WHERE id=?').bind(booked.id).run();
  assert.equal((await reserve({})).status,201);
  assert.equal((await reserve({weekly:false,firstDay:after(monday,65)})).status,409);
  assert.equal((await reserve({weekly:false,firstDay:after(monday,1),start:611,end:703})).status,201);
  assert.equal((await reserve({weekdays:[5]})).status,201);
  assert.equal((await reserve({start:900,end:1440})).status,201);
  assert.equal((await reserve({weekdays:[]})).status,400);
  assert.equal((await reserve({weekdays:[3],lastDay:monday})).status,400);
  assert.equal((await reserve({firstDay:after(monday,1),lastDay:after(monday,2),weekdays:[1,2],start:420,end:500})).status,201);
  assert.equal((await reserve({firstDay:monday,lastDay:after(monday,1),weekdays:[1,3],start:420,end:500})).status,201);
});
test('Booking dan blok bersamaan hanya mengalokasikan slot satu kali',async t=>{
  const {DB,call,form}=await fixture();t.after(()=>DB.close());
  const block={court:form.court,start:form.start,end:form.end,firstDay:form.day,weekly:false};
  const results=await Promise.all([call('bookings',form),call('admin/blocks',block,'admin-key')]);
  assert.deepEqual(results.map(r=>r.status).sort(),[201,409]);
});

test('QRIS, kode unik, konfirmasi sudah bayar, ACC dan tolak admin dengan notifikasi WhatsApp',async t=>{
  const {DB,call,form,env,who}=await fixture();
  const sent=[],realFetch=globalThis.fetch;
  globalThis.fetch=async(url,init)=>{sent.push({url,headers:init.headers,body:JSON.parse(init.body)});return Response.json({success:true,message:'ok'})};
  t.after(()=>{globalThis.fetch=realFetch;DB.close()});
  delete env.PAYMENT_INSTRUCTIONS;env.RJS_API_KEY='rjs-key';
  assert.equal((await call('bookings',form)).status,503);
  const png='data:image/png;base64,'+Buffer.from('qris-image').toString('base64');
  assert.equal((await call('admin/qris',{image:png})).status,403);
  assert.equal((await call('admin/qris',{image:'data:text/html;base64,AAAA'},'admin-key')).status,400);
  const qris=(await call('admin/qris',{image:png},'admin-key')).data.qris;
  const image=await app(new Request('http://booking.test'+qris),env);
  assert.equal(image.headers.get('Content-Type'),'image/png');assert.equal(Buffer.from(await image.arrayBuffer()).toString(),'qris-image');

  const other=who(),first=(await call('bookings',form)).data,second=(await call('bookings',{...form,court:'voli-2',...other})).data;
  for(const [b,from] of [[first,form.phone],[second,other.phone]])assert.equal((await call('webhooks/whatsapp',{from,text:b.otp},'wa-key')).status,200);
  const [p1,p2]=await Promise.all([first,second].map(async b=>(await call('booking',undefined,b.token)).data));
  assert.equal(p1.qris,qris);assert.notEqual(p1.amount,p2.amount);
  assert.equal(sent.length,2);
  assert.deepEqual([sent[0].url,sent[0].headers['x-api-key'],sent[0].body.sender,sent[0].body.nomor],['https://rjsgateway.pstx.my.id/api/send/number','rjs-key','hava','6281234567890']);
  assert.match(sent[0].body.mediaUrl,/^http:\/\/booking\.test\/api\/qris\/\d+\.png$/);assert.equal((await app(new Request(sent[0].body.mediaUrl),env)).headers.get('Content-Type'),'image/png');assert.ok(sent[0].body.teks.includes(p1.amount.toLocaleString('id-ID')));

  assert.equal((await call('booking/paid',{},first.token)).data.state,'review');
  assert.equal((await call('booking/paid',{},first.token)).status,200);
  const queue=(await call('admin/payments',undefined,'admin-key')).data;
  assert.deepEqual(queue.map(q=>q.state),['review','payment']);
  assert.equal((await call('admin/confirm',{id:first.id,status:'paid',amount:p1.amount-1},'admin-key')).status,400);
  const ok=(await call('admin/confirm',{id:first.id,status:'paid',amount:p1.amount},'admin-key')).data;
  assert.deepEqual(ok,{accepted:true,notified:{sent:true}});
  assert.equal((await call('booking',undefined,first.token)).data.state,'booked');
  assert.ok(sent[2].body.teks.includes('sudah kami terima'));

  assert.equal((await call('admin/reject',{id:second.id,reason:''},'admin-key')).status,400);
  assert.equal((await call('admin/reject',{id:second.id,reason:'Dana belum masuk'},'admin-key')).data.rejected,true);
  const rejected=(await call('booking',undefined,second.token)).data;
  assert.deepEqual([rejected.state,rejected.note],['rejected','Dana belum masuk']);
  assert.ok(sent[3].body.teks.includes('Dana belum masuk'));
  assert.equal((await call('admin/reject',{id:second.id,reason:'Lagi'},'admin-key')).status,409);
  assert.equal((await call('bookings',{...form,court:'voli-2',...other})).status,201);

  globalThis.fetch=async()=>Response.json({success:false,message:'Sender tidak aktif'},{status:400});
  const third=(await call('bookings',{...form,court:'padel-1',...(other.phone='081399990001',other)})).data;
  await call('webhooks/whatsapp',{from:other.phone,text:third.otp},'wa-key');
  const p3=(await call('booking',undefined,third.token)).data;
  assert.equal(p3.state,'payment');
  assert.deepEqual((await call('admin/confirm',{id:third.id,status:'paid',amount:p3.amount},'admin-key')).data.notified,{sent:false,reason:'Sender tidak aktif'});
});

test('Webhook WhatsApp membalas hasil verifikasi: berhasil, kode salah, nomor lain, kedaluwarsa, format JID',async t=>{
  const {DB,call,form,env,who}=await fixture();
  const sent=[],realFetch=globalThis.fetch;
  globalThis.fetch=async(url,init)=>{sent.push(JSON.parse(init.body));return Response.json({success:true})};
  t.after(()=>{globalThis.fetch=realFetch;DB.close()});
  env.RJS_API_KEY='rjs-key';
  const last=()=>sent.at(-1);
  const b=(await call('bookings',form)).data;

  assert.equal((await call('webhooks/whatsapp',{from:form.phone,text:'SMV-000000000000'},'wa-key')).status,404);
  assert.equal(last().nomor,'6281234567890');assert.match(last().teks,/tidak dikenali/);

  assert.equal((await call('webhooks/whatsapp',{from:'081299990000',text:b.otp},'wa-key')).status,404);
  assert.equal(last().nomor,'6281299990000');assert.match(last().teks,/berbeda dengan nomor/);

  assert.equal((await call('webhooks/whatsapp',{from:'6281234567890@s.whatsapp.net',text:' '+b.otp.toLowerCase()+'\n'},'wa-key')).status,200);
  assert.match(last().teks,/^✅ Verifikasi berhasil! Silakan kembali ke aplikasi/);
  assert.equal((await call('booking',undefined,b.token)).data.state,'payment');

  assert.equal((await call('webhooks/whatsapp',{from:form.phone,text:b.otp},'wa-key')).status,200);
  assert.match(last().teks,/sudah terverifikasi/);

  const lateForm={...form,court:'voli-2',...who()},late=(await call('bookings',lateForm)).data;
  DB.prepare('UPDATE bookings SET expires=1 WHERE id=?').bind(late.id).run();
  assert.equal((await call('webhooks/whatsapp',{from:lateForm.phone,text:late.otp},'wa-key')).status,409);
  assert.match(last().teks,/sudah habis/);

  const count=sent.length;
  assert.equal((await call('webhooks/whatsapp',{from:form.phone,text:b.otp},'wa-key',{'X-Sela-Signature':'sha256='+'0'.repeat(64)})).status,403);
  assert.equal(sent.length,count);
});

test('Satu booking per tanggal main untuk tiap nomor dan perangkat, tanggal maksimal 7 hari',async t=>{
  const {DB,call,form,env,who}=await fixture();t.after(()=>DB.close());
  const raw=(body,headers={})=>app(new Request('http://booking.test/api/bookings',{method:'POST',headers,body:JSON.stringify(body)}),env);
  const catalog=(await call('catalog')).data;
  assert.equal(catalog.lastDay,new Date(Date.parse(catalog.today)+6*86400000).toISOString().slice(0,10));
  assert.equal((await call('bookings',{...form,day:catalog.lastDay,...who()})).status,201);
  assert.equal((await call('bookings',{...form,day:new Date(Date.parse(catalog.lastDay)+86400000).toISOString().slice(0,10),...who()})).status,400);
  assert.equal((await call('schedule?court=voli-1&day='+new Date(Date.parse(catalog.lastDay)+86400000).toISOString().slice(0,10))).status,400);

  // Same number: other court or time on the same date is refused, another date is allowed.
  const first=await raw(form);
  assert.equal(first.status,201);
  const cookie=first.headers.get('Set-Cookie');
  assert.match(cookie,/^sm_device=[a-f0-9]{32}; Path=\/api\/; Max-Age=31536000; HttpOnly/);
  const {device}=await first.json();
  const again=await call('bookings',{...form,court:'padel-1',start:900,end:960});
  assert.equal(again.status,409);assert.match(again.data.error,/Satu booking per hari/);
  const nextDay=new Date(Date.parse(form.day)+86400000).toISOString().slice(0,10);
  assert.equal((await call('bookings',{...form,day:nextDay})).status,201);

  // Same device with another number: refused by cookie and by the localStorage copy.
  assert.equal((await raw({...form,court:'voli-2',...who()},{Cookie:cookie.split(';')[0]})).status,409);
  assert.equal((await raw({...form,court:'voli-2',...who(),device})).status,409);
  assert.equal((await raw({...form,court:'voli-2',...who(),device:'f'.repeat(32)})).status,201);

  // Expired or rejected bookings free the date again.
  DB.prepare("UPDATE bookings SET state='rejected' WHERE device=?").bind(device).run();
  assert.equal((await raw({...form,court:'badminton-1',...who()},{Cookie:cookie.split(';')[0]})).status,201);
});

test('Promo gratis per tanggal main: semua lapangan atau unit terpilih, verifikasi WA langsung booked',async t=>{
  const {DB,call,form,env,who}=await fixture();
  const sent=[],realFetch=globalThis.fetch;
  globalThis.fetch=async(url,init)=>{sent.push(JSON.parse(init.body));return Response.json({success:true})};
  t.after(()=>{globalThis.fetch=realFetch;DB.close()});
  env.RJS_API_KEY='rjs-key';
  const shift=(d,n)=>new Date(Date.parse(d)+n*86400000).toISOString().slice(0,10);
  const promo=body=>call('admin/promo',body,'admin-key');
  const to=form.day,after=shift(to,1),from=shift(to,-2);

  assert.equal((await call('admin/promo',{enabled:true,from,to,courts:null})).status,403);
  assert.equal((await promo({enabled:true,from:to,to:from,courts:null})).status,400);
  assert.equal((await promo({enabled:true,from,to,courts:[]})).status,400);
  assert.equal((await promo({enabled:true,from,to,courts:['tidak-ada']})).status,404);
  assert.equal((await promo({enabled:true,from,to,courts:null})).status,200);
  assert.deepEqual((await call('admin/manage',undefined,'admin-key')).data.promo,{enabled:true,from,to,courts:null});
  assert.deepEqual((await call('catalog')).data.promo,{from,to,courts:null});

  // Play date inside the period: Rp0, WhatsApp verification books it straight away without payment.
  const free=(await call('bookings',form)).data;
  assert.equal(free.amount,0);
  assert.equal((await call('webhooks/whatsapp',{from:form.phone,text:free.otp},'wa-key')).status,200);
  const done=(await call('booking',undefined,free.token)).data;
  assert.equal(done.state,'booked');assert.equal(done.amount,0);assert.equal(done.code,undefined);
  assert.match(sent.at(-1).teks,/sudah terkonfirmasi[\s\S]*GRATIS/);
  assert.equal((await call('admin/payments',undefined,'admin-key')).data.length,0);
  assert.equal((await call('schedule?court=voli-1&day='+to)).data[0].status,'booked');
  assert.equal((await call('webhooks/whatsapp',{from:form.phone,text:free.otp},'wa-key')).status,200);
  assert.match(sent.at(-1).teks,/sudah terverifikasi/);

  // The day after the period is paid as usual; the daily limit still applies to free dates.
  const paidForm={...form,day:after};
  const paid=(await call('bookings',paidForm)).data;
  assert.equal(paid.amount,75000);
  await call('webhooks/whatsapp',{from:form.phone,text:paid.otp},'wa-key');
  assert.equal((await call('booking',undefined,paid.token)).data.state,'payment');
  assert.equal((await call('bookings',{...form,court:'voli-2',start:900,end:960})).status,409);

  // Only chosen units; shortening or switching off the period leaves bookings already made unchanged.
  assert.equal((await promo({enabled:true,from,to,courts:['padel-1']})).status,200);
  assert.equal((await call('bookings',{...form,court:'voli-2',...who()})).data.amount,75000);
  assert.equal((await call('bookings',{...form,court:'padel-1',...who()})).data.amount,0);
  assert.equal((await promo({enabled:false,from,to,courts:null})).status,200);
  assert.equal((await call('catalog')).data.promo,null);
  assert.equal((await call('bookings',{...form,court:'badminton-1',...who()})).data.amount,50000);
  assert.equal((await call('booking',undefined,free.token)).data.amount,0);
});

test('Promo gratis di mode demo: simulasi WhatsApp langsung booked',async t=>{
  const {DB,call,form}=await fixture(true);t.after(()=>DB.close());
  assert.equal((await call('admin/promo',{enabled:true,from:form.day,to:form.day,courts:null},'admin-key')).status,200);
  const b=(await call('bookings',form)).data;
  assert.equal(b.amount,0);
  assert.equal((await call('demo/whatsapp',{},b.token)).data.state,'booked');
});

test('Superadmin mengelola admin; admin login lewat WhatsApp dan tidak bisa membuka menu admin',async t=>{
  const {DB,call,form,env}=await fixture();
  const sent=[],realFetch=globalThis.fetch;
  globalThis.fetch=async(url,init)=>{sent.push(JSON.parse(init.body));return Response.json({success:true})};
  t.after(()=>{globalThis.fetch=realFetch;DB.close()});
  env.RJS_API_KEY='rjs-key';
  const last=()=>sent.at(-1);

  assert.equal((await call('admin/admins',{name:'Budi',phone:'081377770001'})).status,403);
  assert.equal((await call('admin/admins',{name:'B',phone:'081377770001'},'admin-key')).status,400);
  assert.equal((await call('admin/admins',{name:'Budi',phone:'081377770001'},'admin-key')).status,201);
  assert.equal((await call('admin/admins',{name:'Budi lagi',phone:'+6281377770001'},'admin-key')).status,409);
  const list=(await call('admin/admins',undefined,'admin-key')).data;
  assert.deepEqual(list.map(a=>[a.name,a.phone]),[['Budi','6281377770001']]);
  assert.equal((await call('admin/manage',undefined,'admin-key')).data.role,'super');

  // Reverse OTP: unregistered numbers and unknown codes are refused, the registered number logs in.
  assert.equal((await call('admin-login',{phone:'12'})).status,400);
  const unknown=await call('admin-login',{phone:form.phone});
  assert.equal(unknown.status,404);assert.match(unknown.data.error,/tidak terdaftar sebagai admin/);
  const login=(await call('admin-login',{phone:'+62 813-7777-0001'})).data;
  assert.match(login.otp,/^SMA-[0-9A-F]{12}$/);assert.equal(login.waNumber,env.WA_NUMBER);
  assert.equal((await call('admin-login',undefined,login.token)).data.state,'wait');
  assert.equal((await call('admin/manage',undefined,login.token)).status,403);
  assert.equal((await call('webhooks/whatsapp',{from:form.phone,text:login.otp},'wa-key')).status,403);
  assert.equal(last().nomor,'6281234567890');assert.match(last().teks,/dibuat untuk nomor WhatsApp lain/);
  assert.equal((await call('webhooks/whatsapp',{from:'081377770001',text:'SMA-000000000000'},'wa-key')).status,404);
  assert.match(last().teks,/tidak dikenali atau sudah kedaluwarsa/);
  assert.equal((await call('admin-login',undefined,login.token)).data.state,'wait');
  assert.equal((await call('webhooks/whatsapp',{from:'6281377770001@s.whatsapp.net',text:login.otp.toLowerCase()},'wa-key')).status,200);
  assert.match(last().teks,/Login admin berhasil\. Halo Budi/);
  assert.deepEqual((await call('admin-login',undefined,login.token)).data,{state:'ok',name:'Budi'});
  assert.equal((await call('webhooks/whatsapp',{from:'081377770001',text:login.otp},'wa-key')).status,200);
  assert.match(last().teks,/sudah dipakai untuk login/);

  // The admin works the console but cannot see or change admins.
  const manage=(await call('admin/manage',undefined,login.token)).data;
  assert.equal(manage.role,'admin');assert.equal(manage.adminName,'Budi');
  assert.equal((await call('admin/payments',undefined,login.token)).status,200);
  assert.equal((await call('admin/promo',{enabled:false,from:form.day,to:form.day,courts:null},login.token)).status,200);
  assert.equal((await call('admin/admins',undefined,login.token)).status,403);
  assert.equal((await call('admin/admins',{name:'Susup',phone:'081377770002'},login.token)).status,403);
  assert.equal((await call('admin/admins/remove',{id:list[0].id},login.token)).status,403);

  // Expired login codes cannot be used; removing an admin or logging out ends the session.
  const stale=(await call('admin-login',{phone:'081377770001'})).data;
  DB.prepare('UPDATE admin_sessions SET expires=1 WHERE otp=?').bind(stale.otp).run();
  assert.equal((await call('webhooks/whatsapp',{from:'081377770001',text:stale.otp},'wa-key')).status,404);
  assert.equal((await call('admin-login',undefined,stale.token)).data.state,'expired');
  const second=(await call('admin-login',{phone:'081377770001'})).data;
  await call('webhooks/whatsapp',{from:'081377770001',text:second.otp},'wa-key');
  assert.equal((await call('admin/logout',{},second.token)).status,200);
  assert.equal((await call('admin/manage',undefined,second.token)).status,403);
  assert.equal((await call('admin/admins/remove',{id:list[0].id},'admin-key')).status,200);
  assert.equal((await call('admin/manage',undefined,login.token)).status,403);
  assert.equal((await call('admin/admins',undefined,'admin-key')).data.length,0);
});

test('Jadwal per lapangan untuk semua admin, data pelanggan hanya superadmin',async t=>{
  const {DB,call,form,env,who}=await fixture();t.after(()=>DB.close());
  const shift=(d,n)=>new Date(Date.parse(d)+n*86400000).toISOString().slice(0,10);
  await call('admin/admins',{name:'Budi',phone:'081377770001'},'admin-key');
  const login=(await call('admin-login',{phone:'081377770001'})).data;
  await call('webhooks/whatsapp',{from:'081377770001',text:login.otp},'wa-key');

  // Booked (paid), waiting for WhatsApp, never verified (expired), and an admin block on the same date.
  const paid=(await call('bookings',form)).data;
  await call('webhooks/whatsapp',{from:form.phone,text:paid.otp},'wa-key');
  const due=(await call('booking',undefined,paid.token)).data;
  assert.equal((await call('admin/confirm',{id:paid.id,status:'paid',amount:due.amount},'admin-key')).status,200);
  const waiting={...form,court:'voli-2',...who()};
  await call('bookings',waiting);
  const lapsed={...form,court:'padel-1',...who()},gone=(await call('bookings',lapsed)).data;
  DB.prepare('UPDATE bookings SET expires=1 WHERE id=?').bind(gone.id).run();
  await call('bookings',{...form,court:'padel-1',...who()}).then(r=>DB.prepare('UPDATE bookings SET expires=1 WHERE id=?').bind(r.data.id).run());
  assert.equal((await call('admin/blocks',{court:'badminton-1',start:600,end:660,firstDay:form.day,weekly:false},'admin-key')).status,201);

  const day=(await call('admin/schedule?day='+form.day,undefined,login.token)).data;
  assert.deepEqual(day.bookings.map(b=>[b.court,b.state,b.name]).sort(),[['voli-1','booked','Contoh'],['voli-2','wa','Contoh']]);
  assert.equal(day.bookings.find(b=>b.court==='voli-1').phone,'6281234567890');
  assert.deepEqual(day.blocks.map(b=>[b.court,b.start,b.end]),[['badminton-1',600,660]]);
  assert.equal(day.courts.length,4);
  assert.equal((await call('admin/schedule?day='+shift(day.today,-30),undefined,login.token)).status,200);
  assert.equal((await call('admin/schedule?day='+shift(day.today,-31),undefined,login.token)).status,400);
  assert.equal((await call('admin/schedule?day='+shift(day.lastDay,1),undefined,'admin-key')).status,400);
  assert.equal((await call('admin/schedule?day='+form.day)).status,403);

  // Customers: only the superadmin; status from the booking history of each number.
  assert.equal((await call('admin/customers',undefined,login.token)).status,403);
  assert.equal((await call('admin/customers/history?phone='+form.phone,undefined,login.token)).status,403);
  const customers=(await call('admin/customers',undefined,'admin-key')).data;
  const byPhone=Object.fromEntries(customers.map(c=>[c.phone,c]));
  const first=byPhone['6281234567890'];
  assert.equal(first.booked,1);assert.equal(first.verified,1);assert.equal(first.paid,due.amount);assert.equal(first.name,'Contoh');
  assert.equal(byPhone[waiting.phone.replace(/^0/,'62')].verified,0);
  assert.equal(byPhone[lapsed.phone.replace(/^0/,'62')].attempts,1);
  assert.equal(customers.length,4);
  const history=(await call('admin/customers/history?phone='+form.phone,undefined,'admin-key')).data;
  assert.deepEqual(history.map(h=>[h.court,h.state]),[['Voli-1','booked']]);
});
