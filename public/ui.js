import { esc, money, clock, dateLabel, today, opt, api } from './common.js?v=20261209.15';
const $ = id => document.getElementById(id);
const paths = {
 clock:'<circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/>',
 check:'<circle cx="12" cy="12" r="9"/><path d="m7.5 12 3.2 3.3 5.8-6.4"/>',
 calendar:'<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18m-13 5h2m4 0h2"/>',
 ticket:'<path d="M3 5h18v5a2 2 0 0 0 0 4v5H3v-5a2 2 0 0 0 0-4zM15 6v2m0 3v2m0 3v2"/>',
 search:'<circle cx="10" cy="10" r="6.5"/><path d="m15 15 5 5"/>',left:'<path d="m14 5-7 7 7 7"/>',right:'<path d="m9 5 7 7-7 7"/>',close:'<path d="m6 6 12 12M18 6 6 18"/>',
 grid:'<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
 court:'<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M12 5v14M5 9h3v6H5m14-6h-3v6h3"/>',
 voli:'<circle cx="12" cy="12" r="9"/><path d="m12 12 1-9m-1 9-8 4m8-4 7 6M7 4c1 3 2 5 5 8m8-6c-2 1-4 3-5 7m-5 8c0-3-1-5-3-7"/>',
 padel:'<ellipse cx="13.6" cy="9.4" rx="6.3" ry="7.5" transform="rotate(35 13.6 9.4)"/><path d="m9 15-6 7m8-14h.1m3 3h.1m2-5h.1"/>',
 share:'<path d="M12 3v12M7.5 7.5 12 3l4.5 4.5"/><path d="M8 10H6.5A2.5 2.5 0 0 0 4 12.5v6A2.5 2.5 0 0 0 6.5 21h11a2.5 2.5 0 0 0 2.5-2.5v-6a2.5 2.5 0 0 0-2.5-2.5H16"/>',
 addBox:'<rect x="4" y="4" width="16" height="16" rx="3.5"/><path d="M12 8.5v7m-3.5-3.5h7"/>',
 phone:'<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18.5h2"/>',
 badminton:'<path d="m5 15 5 4 11-13-2-3-3 1-3-2-3 2zm1 0-2 2a3 3 0 0 0 4 4l2-2M8 16l7-11m-5 12 8-10"/>'
};
function icon(name){return '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+(paths[name]||paths.court)+'</svg>'}
document.querySelectorAll('[data-icon]').forEach(node=>{node.outerHTML=icon(node.dataset.icon)});
let data,filter='all',slide=0,revision=0,poll;
const dialog=$('dialog'),pane=$('pane');
function show(crumb,html,stage){
 clearInterval(poll);revision++;
 $('crumb').textContent=stage ? 'Langkah '+stage+' dari 4 · '+crumb : crumb;
 pane.innerHTML=(stage?'<div class="stageTrack" aria-hidden="true">'+[1,2,3,4].map(n=>'<i class="'+(n<=stage?'done':'')+'"></i>').join('')+'</div>':'')+html;
 const heading=pane.querySelector('h2');
 if(heading)heading.tabIndex=-1;
 if(!dialog.open)dialog.showModal();
 heading?.focus({preventScroll:true});
 dialog.scrollTop=0;return revision;
}
function warn(message){let e=$('error');if(!e){e=document.createElement('p');e.id='error';e.className='error';e.setAttribute('role','alert');pane.append(e)}e.textContent=message}
function bindForm(id,handler){
 $(id).onsubmit=async e=>{e.preventDefault();const form=e.currentTarget,btn=form.querySelector('button[type=submit]');btn.disabled=true;
 try{await handler(Object.fromEntries(new FormData(form)),form)}catch(error){if(form.isConnected)warn(error.message)}finally{btn.disabled=false}};
}
function bindActions(id,fn){$(id).onclick=async e=>{const btn=e.currentTarget;btn.disabled=true;try{await fn()}catch(error){if(btn.isConnected)warn(error.message)}finally{btn.disabled=false}}}
// Free launch period (by play date) from the catalog; the server decides the final price when the booking is made.
const freeOn=(court,day)=>{const p=data?.promo;return !!p&&day>=p.from&&day<=p.to&&(!p.courts||p.courts.includes(court))};
const shortDate=d=>new Date(d+'T12:00:00+07:00').toLocaleDateString('id-ID',{day:'numeric',month:'short',timeZone:'Asia/Jakarta'});
const longDate=d=>new Date(d+'T12:00:00+07:00').toLocaleDateString('id-ID',{day:'numeric',month:'short',year:'numeric',timeZone:'Asia/Jakarta'});
// Promo running today and covering every given unit (e.g. all units of a sport, or all active units).
const promoNow=courts=>{const p=data?.promo;return !!p&&p.from<=data.today&&data.today<=p.to&&courts.length>0&&courts.every(c=>!p.courts||p.courts.includes(c.id))};
function freeUntil(courts){
 const p=data?.promo;if(!p)return null;
 const first=p.from>data.today?p.from:data.today,last=p.to<data.lastDay?p.to:data.lastDay;
 return first<=last&&courts.some(c=>!p.courts||p.courts.includes(c.id))?p.to:null;
}
function saved(){try{return JSON.parse(localStorage.getItem('sela-bookings')||'[]')}catch{return []}}
function keep(token){const list=[token,...saved().filter(t=>t!==token)];localStorage.setItem('sela-bookings',JSON.stringify(list))}
// Backup for the server's device cookie: one active booking per play date per device.
function deviceId(){try{return localStorage.getItem('sela-device')||undefined}catch{}}
function keepDevice(id){try{if(id)localStorage.setItem('sela-device',id)}catch{}}
function unitName(id){return data?.courts.find(c=>c.id===id)?.name||id}
function activeSports(){return data.sports.filter(s=>data.courts.some(c=>c.sport===s.id))}
function cards(updateFilters=true){
 const query=$('search').value.trim().toLowerCase(),active=activeSports();
 if(!active.some(s=>s.id===filter))filter='all';
 if(updateFilters)$('filters').innerHTML=[{id:'all',name:'Semua'},...active].map(s=>'<button class="chip" data-sport="'+esc(s.id)+'" aria-pressed="'+(s.id===filter)+'">'+icon(s.id==='all'?'grid':s.id)+esc(s.name)+'</button>').join('');
 const matched=active.filter(s=>(filter==='all'||s.id===filter)&&(s.name.toLowerCase().includes(query)||data.courts.some(c=>c.sport===s.id&&c.name.toLowerCase().includes(query))));
 $('cards').innerHTML=matched.map(s=>{
 const courts=data.courts.filter(c=>c.sport===s.id),rate=Math.min(...courts.map(c=>c.rate));
 return '<article class="card" data-sport="'+esc(s.id)+'"><div class="cardPic"><img src="/katalog/'+esc(s.image)+'" alt="'+esc(s.alt)+'"><span class="unitTag">'+icon('court')+courts.length+' unit</span></div><div class="cardBody"><div class="cardTitle"><h3>'+esc(s.name)+'</h3><span>'+icon(s.id)+'</span></div><div class="price">'+(promoNow(courts)?'<strong class="freePrice">Gratis sampai '+esc(longDate(data.promo.to))+'</strong>':'Mulai <strong>'+money(rate)+'</strong> / jam'+(freeUntil(courts)?'<span class="freeTag">Gratis s.d. '+esc(shortDate(freeUntil(courts)))+'</span>':''))+'</div><div class="cardActions"><button class="cardBtn" data-view="'+esc(s.id)+'" aria-label="Lihat jadwal '+esc(s.name)+'">'+icon('calendar')+' Lihat jadwal</button><button class="cardBtn book" data-open="'+esc(s.id)+'" aria-label="Booking '+esc(s.name)+'">'+icon('ticket')+' Booking</button></div></div></article>'}).join('')||'<p class="empty">Lapangan tidak ditemukan.</p>';
}
async function load(){
 data=await api('catalog');
 $('hours').innerHTML=icon('clock')+' Jam main '+clock(data.opening)+'–'+clock(data.closing)+' WIB';
 $('catalogCount').textContent=activeSports().length+' olahraga · '+data.courts.length+' unit lapangan';
 cards();
 updateGallery();
}
$('search').oninput=()=>data&&cards(false);
$('filters').onclick=e=>{const b=e.target.closest('[data-sport]');if(b && filter!==b.dataset.sport){
 filter=b.dataset.sport;
 for(const chip of $('filters').children)chip.setAttribute('aria-pressed',String(chip===b));
 b.scrollIntoView({block:'nearest',inline:'nearest',behavior:matchMedia('(prefers-reduced-motion:reduce)').matches?'auto':'smooth'});
 cards(false);
}};
$('cards').onclick=e=>{const b=e.target.closest('[data-open],[data-view]');if(b)schedule(b.dataset.open||b.dataset.view,null,null,b.dataset.view?'view':'book')};
const actionPhotos=new Set(['padel','voli','badminton']);
let slides=[],currentSport='padel';
function updateGallery(){
 const active=activeSports();
 slides=[...active.filter(s=>s.id==='padel'),...active.filter(s=>s.id!=='padel')];
 slide=Math.max(0,slides.findIndex(s=>s.id===currentSport));
 if(slides.length)changeSlide(0);
 $('arena').classList.toggle('no-slides',!slides.length);
}
function changeSlide(step){
 if(!slides.length)return;
 slide=(slide+step+slides.length)%slides.length;
 const sport=slides[slide],frame=$('photos');
 currentSport=sport.id;
 const src=actionPhotos.has(sport.id)?'/aksi/'+sport.id+'.webp':'/katalog/'+sport.image;
 let next=Array.from(frame.children).find(img=>img.getAttribute('src')===src);
 if(!next){
   next=document.createElement('img');
   next.alt='';next.className='heroPhoto';next.src=src;frame.append(next);
 }
 const reveal=()=>{
   if(currentSport!==sport.id)return;
   for(const img of frame.children)img.classList.toggle('current',img===next);
   $('slideTitle').textContent=sport.name;$('slideIcon').innerHTML=icon(sport.id);
   $('slideCount').textContent=(slide+1)+' / '+slides.length;
 };
 if(next.complete && next.naturalWidth)reveal();
 else{
   next.onload=reveal;
   next.onerror=()=>{const fallback='/katalog/'+sport.image;if(next.getAttribute('src')!==fallback)next.src=fallback};
 }
 $('prev').disabled=$('next').disabled=slides.length<2;
}
$('prev').onclick=()=>changeSlide(-1);$('next').onclick=()=>changeSlide(1);
let swipe;
const arena=$('arena'), fineMotion=matchMedia('(hover:hover) and (pointer:fine) and (prefers-reduced-motion:no-preference)');
arena.addEventListener('pointerdown',e=>{
 if(e.pointerType==='touch'&&!e.target.closest('button'))swipe={id:e.pointerId,x:e.clientX,y:e.clientY};
});
arena.addEventListener('pointerup',e=>{
 if(swipe?.id!==e.pointerId)return;
 const dx=e.clientX-swipe.x,dy=e.clientY-swipe.y;swipe=null;
 if(Math.abs(dx)>45&&Math.abs(dx)>Math.abs(dy)*1.5)changeSlide(dx<0?1:-1);
});
arena.addEventListener('pointercancel',()=>{swipe=null});
arena.addEventListener('pointermove',e=>{
 if(!fineMotion.matches || e.pointerType!=='mouse')return;
 const box=arena.getBoundingClientRect();
 arena.style.setProperty('--px',((e.clientX-box.left)/box.width-.5)*8+'px');
 arena.style.setProperty('--py',((e.clientY-box.top)/box.height-.5)*5+'px');
});
arena.addEventListener('pointerleave',()=>{arena.style.removeProperty('--px');arena.style.removeProperty('--py')});
$('close').onclick=()=>dialog.close();
dialog.onclose=()=>{clearInterval(poll);revision++};
dialog.onclick=e=>{if(e.target===dialog){const r=dialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close()}};
$('guide').onclick=()=>{
 const steps=['Pilih unit, tanggal (hari ini sampai 6 hari ke depan), dan jam bermain hingga 4 jam. Satu nomor dan satu perangkat hanya bisa booking sekali per tanggal.',
  'Isi nama dan nomor WhatsApp, lalu kirim kode dari nomor tersebut dalam 5 menit.'];
 // During a free period for every unit the payment steps disappear from the guide.
 if(promoNow(data?.courts||[]))steps.push('<b>Verifikasi otomatis.</b> Booking langsung terkonfirmasi setelah kode WhatsApp terkirim, tanpa pembayaran. Gratis sampai '+esc(longDate(data.promo.to))+'.');
 else steps.push('Scan QRIS dan bayar tepat sesuai nominal (termasuk kode unik) dalam 15 menit, lalu tekan Saya sudah bayar.'+(data?.promo?' Selama promo gratis ('+esc(shortDate(data.promo.from))+'–'+esc(shortDate(data.promo.to))+', dihitung dari tanggal main) untuk '+esc(data.promo.courts?data.courts.filter(c=>data.promo.courts.includes(c.id)).map(c=>c.name).join(', '):'semua lapangan')+', langkah ini dilewati dan booking langsung terkonfirmasi setelah verifikasi WhatsApp.':''),
  'Admin mencocokkan pembayaran dan mengirim konfirmasi ke WhatsApp. Booking tersimpan di Booking saya.');
 show('Panduan','<h2>Cara booking</h2><ol>'+steps.map(t=>'<li><p>'+t+'</p></li>').join('')+'</ol>');
};
$('footGuide').onclick=()=>$('guide').click();
// Bookable dates only (today … lastDay), as tiles: native date pickers ignore max on some phones.
function dayPicker(){
 const start=today(),last=data.lastDay||start,tiles=[];
 for(let d=start;d<=last&&tiles.length<31;d=new Date(Date.parse(d)+86400000).toISOString().slice(0,10)){
   const at=new Date(d+'T12:00:00+07:00'),part=o=>at.toLocaleDateString('id-ID',{...o,timeZone:'Asia/Jakarta'});
   tiles.push('<label><input class="sr" type="radio" name="day" value="'+d+'" aria-label="'+esc(dateLabel(d))+'"><span><small>'+(d===start?'Hari ini':esc(part({weekday:'short'})))+'</small><b>'+esc(part({day:'numeric'}))+'</b><small>'+esc(part({month:'short'}))+'</small></span></label>');
 }
 return '<div id="dayPick" class="dayPick"><fieldset><legend>Tanggal main</legend><div class="dayRow scroller">'+tiles.join('')+'</div></fieldset><input type="hidden" id="day"></div>';
}
function schedule(sport,initialCourt,initialDay,mode='book'){
 const courts=data.courts.filter(c=>c.sport===sport),s=data.sports.find(s=>s.id===sport);
 const version=show('Jadwal lapangan','<h2>'+esc(s.name)+'</h2><label>Unit lapangan<select id="unit">'+courts.map(c=>opt(c.id,c.name)).join('')+'</select></label>'+dayPicker()+'<div id="slots" aria-live="polite"></div>',mode==='view'?undefined:1);
 $('unit').value=initialCourt||courts[0].id;
 const pick=$('dayPick').querySelectorAll('input[name=day]'),first=[...pick].find(r=>r.value===initialDay)||pick[0];
 first.checked=true;$('day').value=first.value;first.parentElement.scrollIntoView?.({block:'nearest',inline:'nearest'});
 let req=0;
 async function refresh(){
   const serial=++req,unit=$('unit').value,day=$('day').value,slot=$('slots');
   $('dayPick').querySelectorAll('input[name=day]').forEach(r=>r.parentElement.classList.toggle('free',freeOn(unit,r.value)));
   if(slot.childElementCount){slot.classList.add('loading');slot.setAttribute('aria-busy','true')}else slot.textContent='Memuat jadwal…';
   try{
    const blocked=await api('schedule?court='+encodeURIComponent(unit)+'&day='+encodeURIComponent(day));
    if(version!==revision||serial!==req)return;
    slot.classList.remove('loading');slot.removeAttribute('aria-busy');
    const starts=[],free=[];
    const midnight=Date.parse(day+'T00:00:00+07:00');
    for(let m=data.opening;m<data.closing;m+=data.interval){
      starts.push(m);
      if(midnight+m*60000>Date.now() && !blocked.some(b=>b.start<m+data.interval&&b.end>m))free.push(m);
    }
    const status={blocked:'Terpakai',booked:'Dibooking',held:'Sedang diproses'};
    const occupied=blocked.length?'<h3>Jadwal terisi</h3>'+blocked.map(b=>
      '<div class="listRow"><strong>'+clock(b.start)+' – '+clock(b.end)+'</strong><span class="status">'+status[b.status]+'</span></div>').join(''):'';
    if(mode==='view'){
      const cells=starts.map(m=>{const taken=blocked.some(b=>b.start<m+data.interval&&b.end>m),past=midnight+m*60000<=Date.now();
        return '<span class="'+(taken?'taken':past?'past':'free')+'">'+clock(m)+'</span>'}).join('');
      slot.innerHTML='<div class="legend"><span><i class="free"></i>Kosong</span><span><i class="taken"></i>Terisi</span></div><div class="timeGrid viewGrid">'+cells+'</div>'+occupied+
        (free.length?'<button class="action full" id="toBook" type="button">'+icon('ticket')+' Booking di unit ini</button>':'<p class="info">Tidak ada slot tersedia. Pilih tanggal atau unit lain.</p>');
      if(free.length)$('toBook').onclick=()=>schedule(sport,unit,day,'book');
      return;
    }
    if(!free.length){
      slot.innerHTML='<p class="info">Tidak ada slot tersedia. Pilih tanggal atau unit lain.</p>';
      return;
    }
    const tiles=starts.map(m=>{
      const available=free.includes(m),taken=!available&&blocked.some(b=>b.start<m+data.interval&&b.end>m);
      return '<label'+(taken?' class="taken"':'')+'><input class="sr" type="radio" name="start" value="'+m+'" '+
        (available?'':'disabled ')+(m===free[0]?'checked':'')+'><span>'+clock(m)+(taken?'<small>Booked</small>':'')+'</span></label>';
    }).join('');
    slot.innerHTML='<form id="times"><fieldset class="slotChoices"><legend>Pilih jam mulai (WIB)</legend>'+
      '<div class="timeGrid">'+tiles+'</div></fieldset>'+
      '<div class="durPanel">'+
      '<div class="durRead"><div><small>Mulai</small><b id="startRead"></b></div><span class="durLink" aria-hidden="true"><i id="durChip"></i></span><div class="durEnd"><small>Selesai</small><b id="endRead"></b></div></div>'+
      '<input type="range" class="durRange" id="durRange" aria-label="Durasi bermain">'+
      '<div class="durTicks" id="durTicks" aria-hidden="true"></div>'+
      '<div class="durFoot"><b id="estimate"></b></div></div>'+
      '<button class="action full" type="submit">Lanjut isi data</button></form>';
    const rate=courts.find(c=>c.id===unit).rate,step=data.interval,range=$('durRange');
    const startTime=()=>Number($('times').elements.start.value);
    const span=m=>{const h=Math.floor(m/60),r=m%60;return [h&&h+' jam',r&&r+' menit'].filter(Boolean).join(' ')};
    const short=m=>m<60?m+' menit':String(m/60).replace('.',',')+' jam';
    let wanted=60;
    function estimate(){
      const start=startTime(),duration=Number(range.value),min=Number(range.min),max=Number(range.max),end=$('endRead'),text=clock(start+duration);
      range.style.setProperty('--p',max>min?(duration-min)/(max-min):0);
      range.setAttribute('aria-valuetext',span(duration)+', selesai '+text+' WIB');
      $('startRead').textContent=clock(start);
      if(end.textContent!==text){end.textContent=text;end.classList.remove('bump');void end.offsetWidth;end.classList.add('bump')}
      $('durChip').textContent=short(duration);
      $('estimate').innerHTML=freeOn(unit,day)?'<s>'+esc(money(rate*duration/60))+'</s> Gratis':esc(money(rate*duration/60));
    }
    function ends(){
      const start=startTime();let max=0;
      for(let m=start;m<start+240&&free.includes(m);m+=step)max+=step;
      range.min=step;range.max=max;range.step=step;range.disabled=max<=step;
      range.value=Math.min(Math.max(wanted,step),max);
      $('durTicks').innerHTML=Array.from({length:max/step},(_,i)=>{const d=(i+1)*step;return '<span'+(d%60?'':' class="major"')+'><i></i>'+(d%60?'':'<em>'+d/60+' jam</em>')+'</span>'}).join('');
      estimate();
    }
    ends();
    $('times').addEventListener('change',e=>{if(e.target.name==='start')ends()});
    range.addEventListener('input',()=>{wanted=Number(range.value);estimate()});
    bindForm('times',async v=>details({court:unit,day,start:+v.start,end:+v.start+Number(range.value)},sport,rate));
   }catch(e){if(version===revision&&serial===req){slot.classList.remove('loading');slot.removeAttribute('aria-busy');slot.textContent=e.message}}
 }
 $('unit').onchange=refresh;$('dayPick').onchange=e=>{$('day').value=e.target.value;refresh()};refresh();
}
function summary(b){return '<div class="info ticketSummary"><strong>'+esc(b.courtName || unitName(b.court))+'</strong>'+esc(dateLabel(b.day))+' · '+clock(b.start)+'–'+clock(b.end)+' WIB<br>Total <b>'+(b.amount===0?'Gratis':money(b.amount))+'</b></div>'}
function details(b,sport,rate){
 show('Data pemesan','<h2>Siapa yang akan main?</h2>'+summary({...b,amount:freeOn(b.court,b.day)?0:rate*(b.end-b.start)/60})+'<form id="details"><label>Nama pemesan<input name="name" autocomplete="name" required minlength="2" maxlength="100"></label><label>Nomor WhatsApp<input name="phone" type="tel" autocomplete="tel" placeholder="08…" required></label><p class="hint">Slot akan ditahan 5 menit untuk verifikasi WhatsApp. Satu nomor dan satu perangkat hanya bisa booking sekali per tanggal main.</p><div class="stepNav"><button type="button" id="back" class="light iconBtn" aria-label="Ubah jadwal" title="Ubah jadwal">'+icon('left')+'</button><button type="submit" class="action">Lanjut verifikasi</button></div></form>',2);
 bindActions('back',async()=>{await load();const unit=data.courts.find(c=>c.id===b.court);if(unit)schedule(unit.sport,unit.id,b.day);else dialog.close()});
 bindForm('details',async fields=>{const order=await api('bookings',{body:{...b,...fields,expectedRate:rate,device:deviceId()}});keepDevice(order.device);try{keep(order.token)}catch{}receipt(order,order.token)});
}
const states={wa:'Menunggu WhatsApp',payment:'Menunggu pembayaran',review:'Pembayaran dicek',booked:'Dibooking',rejected:'Pembayaran ditolak',expired:'Kedaluwarsa'};
function amountMarkup(b){const text=money(b.amount);return b.code&&b.price%1000===0?esc(text.slice(0,-3))+'<span>'+esc(text.slice(-3))+'</span>':esc(text)}
function receipt(b,token){
 const version=show(b.demo?'Simulasi booking':'Booking saya','<h2>'+esc(states[b.state])+'</h2>'+summary(b)+'<p class="hint">Kode booking <b>'+esc(b.id)+'</b></p><div id="nextStep"></div>',b.state==='wa'?3:['payment','review'].includes(b.state)?4:undefined);
 const step=$('nextStep');
 if(b.state==='booked'){step.innerHTML='<p class="info finish">'+icon('check')+(b.amount===0?'Jadwal bermain sudah terkonfirmasi. Booking ini gratis, tidak perlu membayar.':'Jadwal bermain sudah terkonfirmasi.')+'</p>';return}
 if(b.state==='expired'||b.state==='rejected'){
  step.innerHTML=(b.state==='rejected'?'<div class="info rejectNote"><strong>Alasan</strong>'+esc(b.note)+'</div><p>Slot sudah dilepas. Jika kamu sudah membayar, hubungi pengelola dengan menyebut kode booking.</p>':'<p>Waktu konfirmasi habis dan slot telah dilepas. Jika sudah transfer, hubungi pengelola dengan kode booking.</p>')+'<button id="again" class="action full">Pilih jadwal lagi</button>';
  const c=data.courts.find(c=>c.id===b.court);
  $('again').onclick=c?()=>schedule(c.sport,c.id):()=>{dialog.close();location.hash='lapangan'};return;
 }
 if(b.state==='wa')step.innerHTML='<p>Kirim kode berikut dari nomor WhatsApp yang didaftarkan.</p><div class="info otp">'+esc(b.otp)+'</div><p class="hint">Sisa waktu <b id="remaining"></b></p>';
 else if(b.state==='payment'){
  step.innerHTML=(b.qris?'<figure class="qris"><img src="'+esc(b.qris)+'" alt="Kode QRIS pembayaran"><figcaption><a href="'+esc(b.qris)+'" download="qris-cendana-sports-center">Simpan gambar QRIS</a></figcaption></figure>':'')+
   '<div class="payAmount"><small>Bayar tepat</small><div class="between"><b>'+amountMarkup(b)+'</b><button type="button" id="copyAmount" class="copyBtn">Salin</button></div>'+
   (b.code?'<small>'+money(b.price)+' + kode unik '+b.code+'. Nominal harus persis agar mudah dicocokkan.</small>':'')+'</div>'+
   (b.instructions?'<p style="white-space:pre-line">'+esc(b.instructions)+'</p>':'')+'<p class="hint">Sisa waktu bayar <b id="remaining"></b></p>';
  $('copyAmount').onclick=async e=>{try{await navigator.clipboard.writeText(String(b.amount));e.currentTarget.textContent='Tersalin'}catch{e.currentTarget.textContent=String(b.amount)}};
 }else step.innerHTML='<div class="info reviewNote">'+icon('clock')+'<span>Terima kasih. Admin sedang mencocokkan pembayaran <b>'+money(b.amount)+'</b>. Konfirmasi akan dikirim ke WhatsApp kamu.</span></div>';
 if(b.demo&&b.state!=='review'){step.insertAdjacentHTML('beforeend','<button id="simulate" class="action full">'+(b.state==='wa'?'Simulasikan verifikasi WhatsApp':'Simulasikan pembayaran')+'</button>');bindActions('simulate',async()=>{const next=await api('demo/'+(b.state==='wa'?'whatsapp':'payment'),{body:{},token});if(revision===version)receipt(next,token)})}
 else if(b.state==='wa')step.insertAdjacentHTML('beforeend','<a class="action full" target="_blank" rel="noopener" href="https://wa.me/'+encodeURIComponent(b.waNumber)+'?text='+encodeURIComponent(b.otp)+'">Kirim kode via WhatsApp</a>');
 else if(b.state==='payment'){step.insertAdjacentHTML('beforeend','<button id="paid" class="action full">'+icon('check')+' Saya sudah bayar</button>');bindActions('paid',async()=>{const next=await api('booking/paid',{body:{},token});if(revision===version)receipt(next,token)})}
 let checking=false,ticks=0;
 function tick(){const seconds=Math.max(0,Math.ceil((b.expires-Date.now())/1000)),left=$('remaining');if(left)left.textContent=Math.floor(seconds/60)+' menit '+seconds%60+' detik';return seconds}
 tick();poll=setInterval(async()=>{const left=tick();if(checking||(++ticks%(b.state==='review'?10:3)!==0&&left>0))return;checking=true;try{const next=await api('booking',{token});if(revision===version&&next.state!==b.state)receipt(next,token)}catch(e){if(revision===version)warn(e.message)}finally{checking=false}},1000);
}
$('mine').onclick=async()=>{
 const version=show('Booking saya','<h2>Booking saya</h2><p>Riwayat booking pada perangkat ini.</p><div id="orders">Memuat…</div>');
 const tokens=saved();
 try{const rows=await Promise.all(tokens.map(async token=>({token,b:await api('booking',{token}).catch(e=>{if(e.message.includes('tidak ditemukan'))return null;throw e})})));
 if(version!==revision)return;
 $('orders').innerHTML=rows.filter(r=>r.b).map(({b,token})=>'<button class="listRow" data-token="'+esc(token)+'"><span><b>'+esc(b.courtName || unitName(b.court))+'</b><small>'+esc(dateLabel(b.day))+' · '+clock(b.start)+'–'+clock(b.end)+'</small></span><span class="status">'+esc(states[b.state])+'</span></button>').join('')||'<p class="info">Belum ada booking di perangkat ini.</p>';
 $('orders').onclick=e=>{const row=e.target.closest('[data-token]');if(row){const r=rows.find(r=>r.token===row.dataset.token);receipt(r.b,r.token)}}
 }catch(e){if(version===revision)$('orders').textContent=e.message}
};
load().catch(e=>{$('cards').textContent=e.message});

window.addEventListener('pageshow',event=>{if(event.persisted)load().catch(e=>{$('cards').textContent=e.message})});

// PWA: installable catalog. Outside the installed app, Chrome/Edge get an install popup (once per tab session);
// iPhone/iPad get a bottom-right button and a popup explaining Share → Add to Home Screen in Safari.
const install=$('install'),fab=$('installFab');
const standalone=()=>matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;
const ua=navigator.userAgent,isIOS=/iPad|iPhone|iPod/.test(ua)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
const isSafari=isIOS&&/Safari\//.test(ua)&&!/CriOS|FxiOS|EdgiOS|OPiOS|GSA\/|Instagram|FBAN|FBAV|Line\//.test(ua);
let deferredInstall=null;
if('serviceWorker' in navigator)addEventListener('load',()=>navigator.serviceWorker.register('/sw.js').catch(()=>{}));
const firstTime=name=>{try{if(sessionStorage.getItem(name))return false;sessionStorage.setItem(name,'1')}catch{}return true};
// Wait for the splash screen, and never cover a booking dialog the visitor already opened.
const whenFree=fn=>setTimeout(()=>{if(!dialog.open&&!standalone())fn()},document.documentElement.classList.contains('splash')?2600:900);
function openInstall(html){$('installPane').innerHTML=html;if(!install.open)install.showModal()}
$('installClose').onclick=()=>install.close();
install.onclick=e=>{if(e.target===install)install.close()};
const appHead='<div class="installHead"><img src="/brand/icon-192.png" alt="" width="56" height="56"><div><h2 id="installTitle">Pasang aplikasi</h2><p>Cendana Sports Center di layar utama: buka jadwal dan booking lebih cepat, tanpa mengetik alamat.</p></div></div>';
function iosGuide(){
  const steps=(isSafari?[]:['<span class="stepIcon">'+icon('phone')+'</span><span>Buka halaman ini di <b>Safari</b>. Menu pasang aplikasi paling lengkap ada di Safari.</span>']).concat([
    '<span class="stepIcon">'+icon('share')+'</span><span>Ketuk tombol <b>Bagikan</b> di bar Safari (bawah layar di iPhone, atas di iPad).</span>',
    '<span class="stepIcon">'+icon('addBox')+'</span><span>Geser ke bawah, lalu pilih <b>Tambah ke Layar Utama</b> (Add to Home Screen).</span>',
    '<span class="stepIcon">'+icon('check')+'</span><span>Ketuk <b>Tambah</b>. Ikon Cendana muncul di layar utama, buka aplikasi dari ikon itu.</span>']);
  openInstall(appHead+'<ol class="installSteps">'+steps.map(t=>'<li>'+t+'</li>').join('')+'</ol><button type="button" class="action full" id="installOk">Mengerti</button>');
  $('installOk').onclick=()=>install.close();
}
function installCard(){
  if(!deferredInstall)return;
  openInstall(appHead+'<button type="button" class="action full" id="installNow">'+icon('addBox')+' Pasang sekarang</button><button type="button" class="light full" id="installLater">Nanti saja</button>');
  $('installLater').onclick=()=>install.close();
  $('installNow').onclick=async()=>{const prompt=deferredInstall;deferredInstall=null;install.close();prompt.prompt();try{await prompt.userChoice}catch{}};
}
if(!standalone()){
  if(isIOS){fab.hidden=false;fab.onclick=iosGuide;if(firstTime('csc-install'))whenFree(iosGuide)}
  addEventListener('beforeinstallprompt',event=>{event.preventDefault();deferredInstall=event;if(firstTime('csc-install'))whenFree(installCard)});
}
addEventListener('appinstalled',()=>{deferredInstall=null;fab.hidden=true;if(install.open)install.close()});
