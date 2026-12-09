import { api, clock, dateLabel, esc, money, opt, today } from './common.js?v=20261209.15';

const $ = id => document.getElementById(id);
const days = ['Minggu','Senin','Selasa','Rabu','Kamis','Jumat','Sabtu'];
const weekOrder = [1,2,3,4,5,6,0];
const sections = {
  courts: ['Daftar unit lapangan','Tambah lapangan'],
  blocks: ['Slot terpakai','Tambah slot'],
  payments: ['Pembayaran menunggu konfirmasi','Muat ulang'],
  qris: ['QRIS pembayaran','Unggah QRIS'],
  promo: ['Promo gratis','Atur gratis'],
  admins: ['Daftar admin','Tambah admin'],
  schedule: ['Jadwal per lapangan','Muat ulang'],
  customers: ['Pelanggan','Muat ulang'],
};
let key, data, payments, admins=[], tab='courts', revision=0, waTimer;
let sched=null, schedDay=null, customers=null, custFilter='all', custQuery='';
// WhatsApp logins get a 12-hour session token, kept for this tab so a refresh does not log the admin out.
const SESSION='csc-admin-session';
const phoneText=p=>'0'+String(p).slice(2);
const editor=$('editor'), form=$('editForm');
const call=(path,body)=>api('admin/'+path,{body,token:key});
const sport=id=>data.sports.find(item=>item.id===id);
const unit=id=>data.courts.find(item=>item.id===id);

function message(text, error=false) {
  $('message').hidden=!text;
  $('message').className=error?'error':'notice';
  $('message').textContent=text;
}
function record(main,action,id,label,extra='',image='') {
  return '<li>'+image+'<div class="record-main">'+main+'</div>'+extra+
    '<button class="light" data-action="'+action+'" data-id="'+esc(id)+'">'+label+'</button></li>';
}
function period(block) {
  if (!block.weekly) return dateLabel(block.first_day);
  const repeating=weekOrder.filter(day=>block.weekday_mask & (1<<day)).map(day=>days[day]).join(', ');
  return 'Setiap '+repeating+' · '+dateLabel(block.first_day)+(block.last_day?' s.d. '+dateLabel(block.last_day):' dan seterusnya');
}
function blockText(b) {
  return '<b>'+esc(unit(b.court).name)+' · '+clock(b.start)+'–'+clock(b.end)+' WIB</b><small>'+esc(period(b))+'</small>';
}
function render() {
  const available=data.courts.filter(court=>court.active).length,superadmin=data.role==='super';
  if((tab==='admins'||tab==='customers')&&!superadmin)tab='courts';
  document.querySelector('[data-tab=admins]').hidden=!superadmin;
  document.querySelector('[data-tab=customers]').hidden=!superadmin;
  $('unitCount').textContent=available+' dari '+data.courts.length+' unit aktif · Masuk sebagai '+data.adminName;
  document.querySelectorAll('[data-tab]').forEach(button=>{
    if(button.dataset.tab===tab)button.setAttribute('aria-current','page');
    else button.removeAttribute('aria-current');
  });
  [$('heading').textContent,$('add').textContent]=sections[tab];
  let rows=[],empty='';
  if(tab==='courts'){
    rows=data.courts.map(c=>{
      const category=sport(c.sport);
      return record('<b>'+esc(c.name)+'</b><small>'+esc(category.name)+' · '+money(c.rate)+' per jam</small>',
        'court',c.id,'Edit','<span class="pill'+(c.active?'':' off')+'">'+(c.active?'Aktif':'Nonaktif')+'</span>'+
        '<button class="light" data-action="rate" data-id="'+esc(c.id)+'">Ubah tarif</button>',
        '<img src="/katalog/'+esc(category.image)+'" alt="">');
    });
    empty='Belum ada unit lapangan.';
  }else if(tab==='blocks'){
    rows=data.blocks.map(b=>record(blockText(b),'remove',b.id,'Hapus'));
    empty='Belum ada slot terpakai yang berlaku.';
  }else if(tab==='payments'){
    rows=payments.map(b=>record('<b>'+money(b.amount)+' · '+esc(b.name)+'</b><small>'+esc(b.id)+' · '+esc(b.court)+' · '+
      esc(dateLabel(b.day))+' · '+clock(b.start)+'–'+clock(b.end)+' WIB</small>','pay',b.id,'Periksa',
      '<span class="pill'+(b.state==='review'?'':' wait')+'">'+(b.state==='review'?'Sudah bayar':'Belum bayar')+'</span>'));
    empty='Belum ada pembayaran menunggu konfirmasi.';
  }else if(tab==='admins'){
    rows=admins.map(a=>record('<b>'+esc(a.name)+'</b><small>WhatsApp '+esc(phoneText(a.phone))+' · ditambahkan '+esc(dateLabel(new Date(a.created+7*3600000).toISOString().slice(0,10)))+'</small>',
      'removeAdmin',a.id,'Hapus','<span class="pill">Admin</span>'));
    empty='Belum ada admin. Admin yang ditambahkan bisa login dengan WhatsApp dan mengelola lapangan, slot, pembayaran, QRIS, dan promo gratis.';
  }else if(tab==='promo'){
    $('entries').innerHTML=promoCard();
    return;
  }else if(tab==='schedule'){
    $('entries').innerHTML=scheduleView();
    $('schedDays')?.querySelector('[aria-pressed=true]')?.scrollIntoView({block:'nearest',inline:'center'});
    return;
  }else if(tab==='customers'){
    $('entries').innerHTML=customersView();
    $('custSearch')?.addEventListener('input',e=>{custQuery=e.target.value;$('custList').innerHTML=customerRows()});
    return;
  }else{
    $('entries').innerHTML=data.qris?'<figure class="qrisAdmin"><img src="'+esc(data.qris)+'" alt="QRIS yang tampil ke pelanggan"><figcaption>Tampil di halaman pembayaran dan dikirim lewat WhatsApp setelah nomor pelanggan terverifikasi.</figcaption></figure>'
      :'<p class="empty">QRIS belum diunggah. Pelanggan belum bisa membayar sampai gambar QRIS tersedia.</p>';
    return;
  }
  $('entries').innerHTML=rows.length?'<ul class="records">'+rows.join('')+'</ul>':'<p class="empty">'+empty+'</p>';
}
async function refresh() {
  const current=++revision;
  const [manage,pending]=await Promise.all([call('manage'),call('payments')]);
  const team=manage.role==='super'?await call('admins'):[];
  const day=tab==='schedule'?await call('schedule?day='+encodeURIComponent(schedDay||manage.today)):null;
  const people=tab==='customers'&&manage.role==='super'?await call('customers'):null;
  if(current!==revision)return false;
  data=manage;payments=pending;admins=team;
  if(day){sched=day;schedDay=day.day}
  if(people)customers=people;
  render();
  return true;
}
function logout() {
  if(key&&sessionStorage.getItem(SESSION)===key)call('logout',{}).catch(()=>{});
  sessionStorage.removeItem(SESSION);stopWa();
  revision++;key=null;data=null;payments=null;admins=[];tab='courts';sched=null;schedDay=null;customers=null;custFilter='all';custQuery='';
  if(editor.open)editor.close();
  $('login').reset();$('entries').replaceChildren();$('workspace').hidden=true;$('logout').hidden=true;
  $('gate').hidden=false;message('');$('login').elements.key.focus();
}
$('logout').onclick=logout;
$('login').onsubmit=async event=>{
  event.preventDefault();
  const login=event.currentTarget,button=login.querySelector('button');
  button.disabled=true;key=login.elements.key.value;
  try{
    if(await refresh()){login.reset();enter()}
  }catch(e){key=null;message(e.message,true)}finally{button.disabled=false}
};
function enter() {
  stopWa();$('gate').hidden=true;$('workspace').hidden=false;$('logout').hidden=false;message('');
}
function stopWa() {clearInterval(waTimer);waTimer=null;$('waStep').hidden=true;$('waStep').replaceChildren();$('waLogin').hidden=false}
// Reverse OTP: the admin enters a registered WhatsApp number first; only then is a code shown, to be sent from that number.
$('waLogin').onclick=()=>{
  const step=$('waStep');
  message('');$('waLogin').hidden=true;step.hidden=false;
  step.innerHTML='<form id="waPhone"><label>Nomor WhatsApp admin<input name="phone" type="tel" inputmode="tel" autocomplete="tel" required placeholder="08…"></label>'+
    '<button type="submit" class="action full">Lanjut</button><button type="button" class="waBtn full" id="waCancel">Batal</button></form>';
  $('waCancel').onclick=stopWa;
  const phoneForm=$('waPhone');phoneForm.elements.phone.focus();
  phoneForm.onsubmit=async event=>{
    event.preventDefault();
    const button=phoneForm.querySelector('[type=submit]');
    button.disabled=true;message('');
    let login;
    try{login=await api('admin-login',{body:{phone:phoneForm.elements.phone.value}})}
    catch(e){
      if(e.status===404){
        // Not a registered admin number: back to the public catalog.
        stopWa();$('waLogin').disabled=true;message(e.message+' Kembali ke katalog…',true);
        setTimeout(()=>location.replace('/'),2000);return;
      }
      message(e.message,true);button.disabled=false;return;
    }
    showCode(login);
  };
};
function showCode(login) {
  const step=$('waStep');
  step.innerHTML='<p>Nomor terdaftar. Kirim kode berikut dari nomor WhatsApp tersebut.</p><div class="info otp">'+esc(login.otp)+'</div>'+
    '<p class="hint">Sisa waktu <b id="waLeft"></b> · menunggu WhatsApp…</p>'+
    '<a class="action full" target="_blank" rel="noopener" href="https://wa.me/'+encodeURIComponent(login.waNumber)+'?text='+encodeURIComponent(login.otp)+'">Kirim kode via WhatsApp</a>'+
    '<button type="button" class="waBtn full" id="waCancel">Batal</button>';
  $('waCancel').onclick=stopWa;
  let ticks=0,checking=false;
  const left=()=>{const ms=Math.max(0,login.expires-Date.now()),m=Math.floor(ms/60000),sec=Math.floor(ms/1000)%60;$('waLeft').textContent=m+':'+String(sec).padStart(2,'0');return ms};
  left();
  waTimer=setInterval(async()=>{
    const ms=left();
    if(checking||(++ticks%2&&ms>0))return;
    checking=true;
    try{
      const status=await api('admin-login',{token:login.token});
      if(!waTimer)return;
      if(status.state==='ok'){
        key=login.token;sessionStorage.setItem(SESSION,key);
        if(await refresh())enter();
      }else if(status.state==='expired'){
        stopWa();message('Kode login kedaluwarsa. Tekan Login pakai WhatsApp untuk kode baru.',true);
      }
    }catch(e){if(waTimer)message(e.message,true)}finally{checking=false}
  },1000);
}
(async()=>{
  const saved=sessionStorage.getItem(SESSION);
  if(!saved)return;
  key=saved;
  try{if(await refresh())enter()}catch{key=null;sessionStorage.removeItem(SESSION)}
})();
document.querySelector('.tabs').onclick=async event=>{
  const button=event.target.closest('[data-tab]');
  if(!button)return;
  tab=button.dataset.tab;message('');render();
  button.scrollIntoView({block:'nearest',inline:'nearest',behavior:matchMedia('(prefers-reduced-motion:reduce)').matches?'auto':'smooth'});
  try{await refresh()}catch(e){if(key)message(e.message,true)}
};

function edit(title,html,submitLabel,save,success) {
  $('editTitle').textContent=title;$('editError').hidden=true;
  form.innerHTML=html+'<button class="action full" type="submit">'+submitLabel+'</button>';
  editor.showModal();
  form.onsubmit=async event=>{
    event.preventDefault();
    const button=form.querySelector('[type=submit]');
    const fields=new FormData(form);
    button.disabled=true;$('editError').hidden=true;
    let result;
    try{
      result=await save(fields);
    }catch(e){
      $('editError').textContent=e.message;$('editError').hidden=false;button.disabled=false;return;
    }
    const done=typeof success==='function'?success(result):success;editor.close();message(done);
    try{await refresh()}catch(e){if(key)message(done+' Daftar belum diperbarui. '+e.message,true)}
  };
}
$('closeEditor').onclick=()=>editor.close();
function courtForm(court) {
  edit(court?'Edit lapangan':'Tambah lapangan',
    '<label>Nama unit<input name="name" minlength="2" maxlength="60" required value="'+esc(court?.name)+'" placeholder="Contoh: Voli-3"></label>'+
    '<div class="pair"><label>Olahraga<select name="sport">'+data.sports.map(s=>opt(s.id,s.name)).join('')+'</select></label>'+
    '<label>Status<select name="active">'+opt('1','Aktif')+opt('0','Nonaktif')+'</select></label></div>'+
    rateField(court?.rate)+
    '<p class="hint">Unit nonaktif ditutup untuk booking baru. Booking yang sudah masuk tetap berlaku.</p>',
    'Simpan lapangan', fields=>call(court?'courts/update':'courts',{
      ...(court&&{id:court.id}),name:fields.get('name'),sport:fields.get('sport'),
      active:fields.get('active')==='1',rate:readRate(fields),
    }),'Lapangan tersimpan.');
  wireRate();
  form.elements.sport.value=court?.sport || data.sports[0].id;
  form.elements.active.value=String(court?.active ?? 1);
}
// Tarif diketik sebagai teks dengan pemisah ribuan. Harga booking = tarif × durasi / 60 menit,
// jadi tarif kelipatan Rp2.000 membuat setiap durasi 30 menit bulat ribuan dan kode unik utuh di 3 digit terakhir.
const rateDurations=[[30,'30 menit'],[60,'1 jam'],[90,'1 jam 30 menit']];
const digits=value=>String(value??'').replace(/\D/g,'').replace(/^0+(?=\d)/,'');
const grouped=value=>{const d=digits(value);return d?Number(d).toLocaleString('id-ID'):''};
function rateField(rate) {
  return '<label>Tarif per jam (Rp)<input name="rate" type="text" inputmode="numeric" autocomplete="off" maxlength="10" required placeholder="Contoh: 120.000" value="'+esc(grouped(rate))+'"></label>'+
    '<div class="rateSim" id="rateSim" aria-live="polite"></div>';
}
function readRate(fields) {
  const rate=Number(digits(fields.get('rate')));
  if(rate<1000||rate>10000000)throw new Error('Tarif per jam antara Rp1.000 dan Rp10.000.000.');
  if(rate%2)throw new Error('Tarif per jam harus kelipatan Rp2 agar tarif 30 menit tidak berkoma.');
  return rate;
}
function wireRate() {
  const input=form.elements.rate,sim=$('rateSim');
  const update=()=>{
    const rate=Number(digits(input.value));
    if(!rate){sim.innerHTML='<p class="hint">Simulasi tarif tampil setelah tarif diisi.</p>';return}
    const cells=rateDurations.map(([m,label])=>{
      const price=rate*m/60,even=price%1000===0;
      return '<div'+(even?'':' class="uneven"')+'><small>'+label+'</small><b>'+(Number.isInteger(price)?money(price):'Rp'+price.toLocaleString('id-ID'))+'</b></div>';
    }).join('');
    let note;
    if(rate%2000===0)note='<p class="rateOk">Semua durasi bulat ribuan. Kode unik tampil utuh di 3 digit terakhir.</p>';
    else{
      const low=Math.floor(rate/2000)*2000,high=low+2000;
      note='<p class="rateWarn">Ada durasi dengan pecahan ratusan, jadi 3 digit terakhir nominal bayar tidak murni kode unik. Gunakan kelipatan Rp2.000: '+
        [low,high].filter(v=>v>=1000&&v<=10000000).map(v=>'<button type="button" class="rateFix" data-rate="'+v+'">'+money(v)+'</button>').join(' atau ')+'</p>';
    }
    sim.innerHTML='<div class="rateGrid">'+cells+'</div>'+note;
  };
  input.oninput=()=>{
    const before=digits(input.value.slice(0,input.selectionStart)).length;
    input.value=grouped(input.value);
    let pos=0,seen=0;
    while(pos<input.value.length&&seen<before){if(/\d/.test(input.value[pos]))seen++;pos++}
    input.setSelectionRange(pos,pos);update();
  };
  sim.onclick=event=>{
    const fix=event.target.closest('.rateFix');
    if(fix){input.value=grouped(fix.dataset.rate);update();input.focus()}
  };
  update();
}
function rateForm(court) {
  edit('Ubah tarif · '+court.name,
    '<p class="hint">Tarif sekarang '+money(court.rate)+' per jam.</p>'+rateField(court.rate)+
    '<p class="hint">Tarif baru berlaku untuk booking berikutnya. Booking yang sudah masuk tetap memakai tarif lama.</p>',
    'Simpan tarif',fields=>call('courts/update',{id:court.id,name:court.name,sport:court.sport,active:Boolean(court.active),rate:readRate(fields)}),
    'Tarif '+court.name+' diperbarui.');
  wireRate();
  form.elements.rate.select();
}
// Free launch period by play date: inside it, WhatsApp verification books straight away without payment.
function promoScope(p) {
  if(!p.courts)return 'Semua lapangan';
  return p.courts.map(id=>unit(id)?.name).filter(Boolean).join(', ') || 'Unit sudah tidak ada';
}
function promoCard() {
  const p=data.promo,t=data.today;
  if(!p)return '<p class="empty">Belum ada periode gratis. Semua booking melalui pembayaran QRIS seperti biasa.</p>';
  const [label,tone]=!p.enabled?['Nonaktif',' off']:t>p.to?['Sudah berakhir',' off']:t<p.from?['Terjadwal',' wait']:['Sedang berlaku',''];
  return '<div class="promoCard"><div class="between"><b>'+esc(dateLabel(p.from))+' s.d. '+esc(dateLabel(p.to))+'</b><span class="pill'+tone+'">'+label+'</span></div>'+
    '<p><small>Berlaku untuk</small>'+esc(promoScope(p))+'</p>'+
    '<p class="hint">Dihitung dari tanggal main. Booking dengan tanggal main di periode ini gratis: setelah verifikasi WhatsApp langsung terkonfirmasi tanpa pembayaran. '+
    'Mulai '+esc(dateLabel(new Date(Date.parse(p.to)+86400000).toISOString().slice(0,10)))+' kembali bayar seperti biasa. Mengubah periode tidak mengubah booking yang sudah dibuat.</p></div>';
}
function promoForm() {
  const p=data.promo || {enabled:true,from:data.today,to:data.today,courts:null};
  edit('Atur promo gratis',
    '<label>Status<select name="enabled">'+opt('1','Aktif')+opt('0','Nonaktif')+'</select></label>'+
    '<div class="pair"><label>Gratis mulai<input type="date" name="from" required value="'+esc(p.from)+'"></label>'+
    '<label>Gratis sampai<input type="date" name="to" required value="'+esc(p.to)+'"></label></div>'+
    '<label>Berlaku untuk<select name="scope">'+opt('all','Semua lapangan')+opt('some','Pilih unit')+'</select></label>'+
    '<fieldset class="weekdays" id="promoUnits"><legend>Unit yang gratis</legend>'+data.courts.map(c=>
      '<label><input type="checkbox" name="courts" value="'+esc(c.id)+'"'+(p.courts?.includes(c.id)?' checked':'')+'>'+esc(c.name)+'</label>').join('')+'</fieldset>'+
    '<p class="hint" id="promoNote"></p>',
    'Simpan pengaturan gratis',fields=>{
      const some=fields.get('scope')==='some',courts=fields.getAll('courts');
      if(some&&!courts.length)throw new Error('Pilih minimal satu unit yang gratis.');
      return call('promo',{enabled:fields.get('enabled')==='1',from:fields.get('from'),to:fields.get('to'),courts:some?courts:null});
    },'Pengaturan gratis tersimpan.');
  const f=form.elements;
  f.enabled.value=p.enabled?'1':'0';f.scope.value=p.courts?'some':'all';
  const note=()=>{
    $('promoUnits').hidden=f.scope.value!=='some';f.to.min=f.from.value;
    const next=f.to.value&&new Date(Date.parse(f.to.value)+86400000).toISOString().slice(0,10);
    $('promoNote').textContent=f.enabled.value==='0'?'Nonaktif: semua booking baru melalui pembayaran seperti biasa.':
      f.from.value&&f.to.value&&f.from.value<=f.to.value?'Tanggal main '+dateLabel(f.from.value)+' s.d. '+dateLabel(f.to.value)+' gratis. Mulai '+dateLabel(next)+' otomatis kembali bayar. Booking yang sudah dibuat tidak berubah.':
      'Tanggal akhir tidak boleh sebelum tanggal mulai.';
  };
  f.enabled.onchange=f.scope.onchange=f.from.onchange=f.to.onchange=note;note();
}
function adminForm() {
  edit('Tambah admin',
    '<label>Nama admin<input name="name" minlength="2" maxlength="60" required placeholder="Contoh: Budi"></label>'+
    '<label>Nomor WhatsApp<input name="phone" type="tel" inputmode="tel" required placeholder="08…"></label>'+
    '<p class="hint">Admin login dengan menekan Login pakai WhatsApp lalu mengirim kode dari nomor ini. Admin bisa mengelola lapangan, slot, pembayaran, QRIS, dan promo gratis, tetapi tidak bisa melihat atau menambah admin.</p>',
    'Simpan admin',fields=>call('admins',{name:fields.get('name'),phone:fields.get('phone')}),'Admin ditambahkan.');
}
function removeAdmin(admin) {
  edit('Hapus admin?','<div class="record-main info"><b>'+esc(admin.name)+'</b><small>WhatsApp '+esc(phoneText(admin.phone))+'</small></div>'+
    '<p>Admin ini langsung keluar dari semua perangkat dan tidak bisa login lagi dengan WhatsApp.</p>',
    'Hapus admin',()=>call('admins/remove',{id:admin.id}),'Admin dihapus.');
}
// Read-only dialog (details), closed by its single button.
function showInfo(title,html) {
  $('editTitle').textContent=title;$('editError').hidden=true;
  form.innerHTML=html+'<button class="action full" type="submit">Tutup</button>';
  form.onsubmit=event=>{event.preventDefault();editor.close()};
  editor.showModal();
}
const waLink=phone=>'<a class="light full waChat" target="_blank" rel="noopener" href="https://wa.me/'+encodeURIComponent(phone)+'">Chat WhatsApp '+esc(phoneText(phone))+'</a>';
const bookingStates={booked:'Booked',payment:'Menunggu bayar',review:'Dicek admin',wa:'Verifikasi WA',rejected:'Ditolak',expired:'Kedaluwarsa'};
const price=b=>b.amount===0?'Gratis':money(b.amount);
const OPEN=7*60,CLOSE=22*60,STEP=30;
const addDays=(d,n)=>new Date(Date.parse(d)+n*86400000).toISOString().slice(0,10);
async function loadSchedule() {
  const current=revision;
  try{
    const day=await call('schedule?day='+encodeURIComponent(schedDay));
    if(current!==revision||tab!=='schedule')return;
    sched=day;render();
  }catch(e){message(e.message,true)}
}
// Every unit side by side for one date: bookings (with customer) and admin blocks; 30 days back to the last bookable date.
function scheduleView() {
  if(!sched)return '<p class="empty">Memuat jadwal…</p>';
  const s=sched,tiles=[];
  for(let d=s.firstDay;d<=s.lastDay;d=addDays(d,1)){
    const at=new Date(d+'T12:00:00+07:00'),part=o=>at.toLocaleDateString('id-ID',{...o,timeZone:'Asia/Jakarta'});
    tiles.push('<button class="dayTile'+(d<s.today?' past':'')+'" data-action="day" data-id="'+d+'" aria-pressed="'+(d===s.day)+'" aria-label="'+esc(dateLabel(d))+'"><small>'+(d===s.today?'Hari ini':esc(part({weekday:'short'})))+'</small><b>'+esc(part({day:'numeric'}))+'</b><small>'+esc(part({month:'short'}))+'</small></button>');
  }
  const courts=s.courts.filter(c=>c.active||s.bookings.some(b=>b.court===c.id)||s.blocks.some(b=>b.court===c.id));
  const booked=s.bookings.filter(b=>b.state==='booked'),pending=s.bookings.length-booked.length;
  const paid=booked.reduce((sum,b)=>sum+b.amount,0),free=booked.filter(b=>b.amount===0).length;
  const used=id=>{const m=s.bookings.filter(b=>b.court===id).reduce((sum,b)=>sum+b.end-b.start,0);return Math.round(m/(CLOSE-OPEN)*100)};
  const rows=(CLOSE-OPEN)/STEP,row=m=>(Math.max(OPEN,Math.min(CLOSE,m))-OPEN)/STEP+2;
  let grid='<div class="schedHead schedTime"></div>'+courts.map((c,i)=>'<div class="schedHead" style="grid-column:'+(i+2)+'"><b>'+esc(c.name)+'</b><small>'+used(c.id)+'% terisi'+(c.active?'':' · nonaktif')+'</small></div>').join('');
  for(let r=0;r<rows;r++){
    const m=OPEN+r*STEP;
    grid+='<div class="schedTime" style="grid-row:'+(r+2)+'">'+(m%60?'':clock(m))+'</div>';
    courts.forEach((c,i)=>{grid+='<div class="schedCell'+(m%60?' half':'')+'" style="grid-column:'+(i+2)+';grid-row:'+(r+2)+'"></div>'});
  }
  courts.forEach((c,i)=>{
    s.blocks.filter(b=>b.court===c.id&&b.end>OPEN&&b.start<CLOSE).forEach(b=>{
      grid+='<button class="slotItem block" data-action="blockInfo" data-id="'+esc(b.id)+'" style="grid-column:'+(i+2)+';grid-row:'+row(b.start)+' / '+row(b.end)+'"><b>Blok admin</b><small>'+clock(b.start)+'–'+clock(b.end)+'</small></button>';
    });
    s.bookings.filter(b=>b.court===c.id).forEach(b=>{
      grid+='<button class="slotItem '+esc(b.state)+'" data-action="booking" data-id="'+esc(b.id)+'" style="grid-column:'+(i+2)+';grid-row:'+row(b.start)+' / '+row(b.end)+'"><b>'+esc(b.name)+'</b><small>'+clock(b.start)+'–'+clock(b.end)+' · '+
        (b.state==='booked'?price(b):esc(bookingStates[b.state]))+'</small></button>';
    });
  });
  return '<div class="dayRow scroller schedDays" id="schedDays">'+tiles.join('')+'</div>'+
    '<h3 class="schedDate">'+esc(dateLabel(s.day))+'</h3>'+
    '<div class="schedStats"><span><b>'+booked.length+'</b> booked</span><span><b>'+pending+'</b> dalam proses</span><span><b>'+free+'</b> gratis</span><span><b>'+money(paid)+'</b> dibayar (ACC)</span><span><b>'+s.blocks.length+'</b> blok admin</span></div>'+
    '<div class="legend schedLegend"><span><i class="booked"></i>Booked</span><span><i class="payment"></i>Menunggu bayar / dicek</span><span><i class="wa"></i>Verifikasi WA</span><span><i class="block"></i>Blok admin</span></div>'+
    '<div class="schedWrap"><div class="schedGrid" style="grid-template-columns:52px repeat('+courts.length+',minmax(140px,1fr));grid-template-rows:auto repeat('+rows+',30px)">'+grid+'</div></div>';
}
function bookingInfo(b) {
  const pay=payments.find(p=>p.id===b.id);
  showInfo(b.name,'<div class="info payCheck"><strong>'+esc(b.name)+'</strong>'+esc(unit(b.court)?.name||b.court)+' · '+esc(dateLabel(sched.day))+' · '+clock(b.start)+'–'+clock(b.end)+' WIB<br>'+
    'Kode booking '+esc(b.id)+'<br>Status <b>'+esc(bookingStates[b.state])+'</b> · '+(b.state==='booked'||b.amount===0?price(b):b.code?money(b.amount)+' (termasuk kode unik '+b.code+')':money(b.amount))+'</div>'+
    waLink(b.phone)+(pay?'<button type="button" class="light full" id="openPay">Periksa pembayaran</button>':''));
  if(pay)$('openPay').onclick=()=>{editor.close();confirmPayment(pay)};
}
// Customers are WhatsApp numbers; status comes from their booking history.
const customerStatus=c=>c.booked>0?['Pernah booking','']:c.verified>0?['Terverifikasi',' wait']:['Tidak verifikasi',' off'];
const customerFilters={all:['Semua',()=>true],booked:['Pernah booking',c=>c.booked>0],verified:['Terverifikasi',c=>!c.booked&&c.verified>0],unverified:['Tidak verifikasi',c=>!c.verified]};
function customerRows() {
  const q=custQuery.trim().toLowerCase(),digits=q.replace(/\D/g,'');
  const list=customers.filter(customerFilters[custFilter][1]).filter(c=>!q||String(c.name).toLowerCase().includes(q)||(digits&&(c.phone.includes(digits)||phoneText(c.phone).includes(digits))));
  if(!list.length)return '<p class="empty">'+(customers.length?'Tidak ada pelanggan yang cocok.':'Belum ada pelanggan yang mencoba booking.')+'</p>';
  return '<ul class="records">'+list.map(c=>{const [label,tone]=customerStatus(c);
    return record('<b>'+esc(c.name)+'</b><small>'+esc(phoneText(c.phone))+' · '+c.attempts+'× coba · '+c.booked+' booked'+(c.free?' ('+c.free+' gratis)':'')+(c.paid?' · '+money(c.paid):'')+' · main terakhir '+esc(dateLabel(c.lastDay))+'</small>',
      'history',c.phone,'Riwayat','<span class="pill'+tone+'">'+label+'</span>')}).join('')+'</ul>';
}
function customersView() {
  if(!customers)return '<p class="empty">Memuat pelanggan…</p>';
  const count=key=>customers.filter(customerFilters[key][1]).length;
  return '<div class="custTools"><div class="filters scroller">'+Object.entries(customerFilters).map(([key,[label]])=>
    '<button class="chip" data-action="filter" data-id="'+key+'" aria-pressed="'+(custFilter===key)+'">'+label+' <small>'+count(key)+'</small></button>').join('')+'</div>'+
    '<input type="search" id="custSearch" placeholder="Cari nama atau nomor…" aria-label="Cari pelanggan" value="'+esc(custQuery)+'"></div>'+
    '<p class="hint">Tidak verifikasi: mengisi form booking tetapi tidak mengirim kode WhatsApp. Terverifikasi: pernah mengirim kode, belum ada booking berhasil. Pernah booking: minimal satu booking terkonfirmasi.</p>'+
    '<div id="custList">'+customerRows()+'</div>';
}
async function customerHistory(c) {
  let list;
  try{list=await call('customers/history?phone='+encodeURIComponent(c.phone))}catch(e){message(e.message,true);return}
  const names=[...new Set(list.map(h=>h.name))].filter(n=>n!==c.name);
  showInfo(c.name,'<p class="hint">'+esc(phoneText(c.phone))+(names.length?' · juga memakai nama '+esc(names.join(', ')):'')+'</p>'+
    '<ul class="records historyList">'+list.map(h=>'<li><div class="record-main"><b>'+esc(h.court)+' · '+esc(dateLabel(h.day))+'</b><small>'+clock(h.start)+'–'+clock(h.end)+' WIB · '+esc(h.id)+' · '+
      (h.verified?price(h)+' · '+esc(bookingStates[h.state]):h.state==='wa'?'Menunggu verifikasi WA':'Tidak verifikasi WA')+(h.note?' · '+esc(h.note):'')+'</small></div></li>').join('')+'</ul>'+waLink(c.phone));
}
function minutes(hhmm) {const [hour,minute]=hhmm.split(':').map(Number);return hour*60+minute}
function blockForm() {
  edit('Tambah slot terpakai',
    '<label>Unit lapangan<select name="court" required>'+data.courts.map(c=>opt(c.id,c.name+(c.active?'':' (nonaktif)'))).join('')+'</select></label>'+
    '<label>Pengulangan<select name="frequency">'+opt('once','Satu tanggal')+opt('weekly','Mingguan')+'</select></label>'+
    '<div class="pair"><label>Jam mulai (WIB)<input type="time" name="start" value="10:00" required></label>'+
    '<label>Jam selesai (WIB)<input type="time" name="end" value="11:00" required></label></div>'+
    '<label><span id="firstLabel">Tanggal main</span><input type="date" name="firstDay" required min="'+today()+'" value="'+today()+'"></label>'+
    '<div id="repeat" hidden><fieldset class="weekdays"><legend>Ulangi setiap</legend>'+weekOrder.map(d=>
      '<label><input type="checkbox" name="weekdays" value="'+d+'">'+days[d]+'</label>').join('')+'</fieldset>'+
    '<label>Tanggal akhir (opsional)<input type="date" name="lastDay" min="'+today()+'"></label>'+
    '<p class="hint">Kosongkan tanggal akhir untuk mengulang sampai slot dihapus.</p></div>',
    'Simpan slot', fields=>{
      const end=minutes(fields.get('end'));
      return call('blocks',{
        court:fields.get('court'),start:minutes(fields.get('start')),end:end || 1440,
        firstDay:fields.get('firstDay'),weekly:fields.get('frequency')==='weekly',
        lastDay:fields.get('lastDay') || null,weekdays:fields.getAll('weekdays').map(Number),
      });
    },'Slot terpakai tersimpan.');
  form.elements.frequency.onchange=()=>{
    const weekly=form.elements.frequency.value==='weekly';
    $('repeat').hidden=!weekly;form.elements.lastDay.disabled=!weekly;
    $('firstLabel').textContent=weekly?'Berlaku mulai':'Tanggal main';
  };
  form.elements.firstDay.onchange=()=>{form.elements.lastDay.min=form.elements.firstDay.value};
  form.elements.frequency.onchange();
}
function removeBlock(block) {
  edit('Hapus slot terpakai?','<div class="record-main info">'+blockText(block)+'</div><p>'+
    (block.weekly?'Semua pengulangan dalam aturan ini akan dihapus.':'Jam ini akan dibuka kembali untuk booking.')+'</p>',
    'Hapus slot',()=>call('blocks/remove',{id:block.id}),'Slot terpakai dihapus.');
}
const whatsappNote=r=>r?.notified?.sent?' WhatsApp terkirim ke pelanggan.':' WhatsApp tidak terkirim'+(r?.notified?.reason?': '+r.notified.reason:'.');
function confirmPayment(payment) {
  const text=money(payment.amount);
  edit('Periksa pembayaran','<div class="info payCheck"><strong>'+esc(payment.name)+' · '+esc(payment.phone)+'</strong>'+esc(payment.court)+' · '+
    esc(dateLabel(payment.day))+' · '+clock(payment.start)+'–'+clock(payment.end)+' WIB<br>Kode booking '+esc(payment.id)+
    '<div class="payExact">'+((payment.amount-payment.code)%1000===0?esc(text.slice(0,-3))+'<span>'+esc(text.slice(-3))+'</span>':esc(text))+'</div><small>'+money(payment.amount-payment.code)+' + kode unik '+payment.code+' · '+
    (payment.state==='review'?'pelanggan menyatakan sudah bayar':'pelanggan belum menekan Saya sudah bayar')+'</small></div>'+
    '<label>Catatan mutasi (opsional)<input name="reference" maxlength="160" placeholder="Contoh: QRIS 14.05 a.n. pelanggan"></label>'+
    '<label>Alasan jika ditolak<textarea name="reason" maxlength="300" rows="2" placeholder="Dikirim ke WhatsApp pelanggan"></textarea></label>',
    'ACC · dana diterima',
    fields=>call('confirm',{id:payment.id,amount:payment.amount,status:'paid',reference:fields.get('reference').trim()}),
    r=>'Pembayaran dikonfirmasi.'+whatsappNote(r));
  form.insertAdjacentHTML('beforeend','<button type="button" class="light full danger" id="reject">Tolak pembayaran</button>');
  $('reject').onclick=async()=>{
    const reason=form.elements.reason.value.trim(),button=$('reject');
    if(reason.length<3){$('editError').textContent='Tulis alasan penolakan untuk pelanggan.';$('editError').hidden=false;form.elements.reason.focus();return}
    button.disabled=true;$('editError').hidden=true;
    try{
      const r=await call('reject',{id:payment.id,reason});
      editor.close();message('Pembayaran ditolak dan slot dilepas.'+whatsappNote(r));
    }catch(e){$('editError').textContent=e.message;$('editError').hidden=false;button.disabled=false;return}
    try{await refresh()}catch(e){if(key)message(e.message,true)}
  };
}
function readImage(file) {
  return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(new Error('Gambar tidak dapat dibaca.'));reader.readAsDataURL(file)});
}
function qrisForm() {
  edit('Unggah QRIS','<label>Gambar QRIS (PNG, JPG, atau WebP, maks. 700 KB)<input type="file" name="image" accept="image/png,image/jpeg,image/webp" required></label>'+
    '<p class="hint">Gambar menggantikan QRIS sebelumnya. Pelanggan melihatnya setelah nomor WhatsApp terverifikasi.</p>',
    'Simpan QRIS',async fields=>{
      const file=fields.get('image');
      if(!/^image\/(png|jpeg|webp)$/.test(file.type))throw new Error('Pilih gambar PNG, JPG, atau WebP.');
      if(file.size>700*1024)throw new Error('Ukuran gambar maksimal 700 KB.');
      return call('qris',{image:await readImage(file)});
    },'QRIS tersimpan.');
}
$('entries').onclick=event=>{
  const button=event.target.closest('[data-action]');
  if(!button)return;
  const {action,id}=button.dataset;
  if(action==='court')courtForm(unit(id));
  if(action==='rate')rateForm(unit(id));
  if(action==='removeAdmin')removeAdmin(admins.find(a=>a.id===id));
  if(action==='booking')bookingInfo(sched.bookings.find(b=>b.id===id));
  if(action==='blockInfo')showInfo('Blok admin','<div class="record-main info">'+blockText(sched.blocks.find(b=>b.id===id))+'</div><p>Diatur dari menu Slot terpakai.</p>');
  if(action==='history')customerHistory(customers.find(c=>c.phone===id));
  if(action==='day'){schedDay=id;loadSchedule()}
  if(action==='filter'){custFilter=id;render()}
  if(action==='remove')removeBlock(data.blocks.find(b=>b.id===id));
  if(action==='pay')confirmPayment(payments.find(b=>b.id===id));
};
$('add').onclick=async()=>{
  if(tab==='courts')return courtForm();
  if(tab==='blocks')return blockForm();
  if(tab==='qris')return qrisForm();
  if(tab==='promo')return promoForm();
  if(tab==='admins')return adminForm();
  try{await refresh();message({payments:'Daftar pembayaran diperbarui.',schedule:'Jadwal diperbarui.',customers:'Data pelanggan diperbarui.'}[tab])}catch(e){message(e.message,true)}
};
