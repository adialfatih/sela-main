import { api, clock, dateLabel, esc, money, opt, today } from './common.js?v=20261208.2';

const $ = id => document.getElementById(id);
const days = ['Minggu','Senin','Selasa','Rabu','Kamis','Jumat','Sabtu'];
const weekOrder = [1,2,3,4,5,6,0];
const sections = {
  courts: ['Daftar unit lapangan','Tambah lapangan'],
  blocks: ['Slot terpakai','Tambah slot'],
  payments: ['Pembayaran menunggu konfirmasi','Muat ulang'],
};
let key, data, payments, tab='courts', revision=0;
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
  const available=data.courts.filter(court=>court.active).length;
  $('unitCount').textContent=available+' dari '+data.courts.length+' unit aktif';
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
        'court',c.id,'Edit','<span class="pill'+(c.active?'':' off')+'">'+(c.active?'Aktif':'Nonaktif')+'</span>',
        '<img src="/katalog/'+esc(category.image)+'" alt="">');
    });
    empty='Belum ada unit lapangan.';
  }else if(tab==='blocks'){
    rows=data.blocks.map(b=>record(blockText(b),'remove',b.id,'Hapus'));
    empty='Belum ada slot terpakai yang berlaku.';
  }else{
    rows=payments.map(b=>record('<b>'+esc(b.id)+' · '+money(b.amount)+'</b><small>'+esc(b.court)+' · '+
      esc(dateLabel(b.day))+' · '+clock(b.start)+'–'+clock(b.end)+' WIB</small>','pay',b.id,'Periksa'));
    empty='Belum ada pembayaran menunggu konfirmasi.';
  }
  $('entries').innerHTML=rows.length?'<ul class="records">'+rows.join('')+'</ul>':'<p class="empty">'+empty+'</p>';
}
async function refresh() {
  const current=++revision;
  const [manage,pending]=await Promise.all([call('manage'),call('payments')]);
  if(current!==revision)return false;
  data=manage;payments=pending;
  render();
  return true;
}
function logout() {
  revision++;key=null;data=null;payments=null;tab='courts';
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
    if(await refresh()){
      login.reset();$('gate').hidden=true;$('workspace').hidden=false;$('logout').hidden=false;message('');
    }
  }catch(e){key=null;message(e.message,true)}finally{button.disabled=false}
};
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
    try{
      await save(fields);
    }catch(e){
      $('editError').textContent=e.message;$('editError').hidden=false;button.disabled=false;return;
    }
    editor.close();message(success);
    try{await refresh()}catch(e){if(key)message(success+' Daftar belum diperbarui. '+e.message,true)}
  };
}
$('closeEditor').onclick=()=>editor.close();
function courtForm(court) {
  edit(court?'Edit lapangan':'Tambah lapangan',
    '<label>Nama unit<input name="name" minlength="2" maxlength="60" required value="'+esc(court?.name)+'" placeholder="Contoh: Voli-3"></label>'+
    '<div class="pair"><label>Olahraga<select name="sport">'+data.sports.map(s=>opt(s.id,s.name)).join('')+'</select></label>'+
    '<label>Status<select name="active">'+opt('1','Aktif')+opt('0','Nonaktif')+'</select></label></div>'+
    '<label>Tarif per jam (Rp)<input name="rate" type="number" min="1000" max="10000000" step="2" required value="'+esc(court?.rate)+'"></label>'+
    '<p class="hint">Unit nonaktif ditutup untuk booking baru. Booking yang sudah masuk tetap berlaku.</p>',
    'Simpan lapangan', fields=>call(court?'courts/update':'courts',{
      ...(court&&{id:court.id}),name:fields.get('name'),sport:fields.get('sport'),
      active:fields.get('active')==='1',rate:Number(fields.get('rate')),
    }),'Lapangan tersimpan.');
  form.elements.sport.value=court?.sport || data.sports[0].id;
  form.elements.active.value=String(court?.active ?? 1);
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
function confirmPayment(payment) {
  edit('Konfirmasi pembayaran','<div class="info"><strong>'+esc(payment.id)+'</strong>'+money(payment.amount)+'</div>'+
    '<label>Referensi mutasi masuk<input name="reference" required maxlength="160"></label>','Konfirmasi dana diterima',
    fields=>call('confirm',{id:payment.id,amount:payment.amount,status:'paid',reference:fields.get('reference')}),
    'Pembayaran dikonfirmasi.');
}
$('entries').onclick=event=>{
  const button=event.target.closest('[data-action]');
  if(!button)return;
  const {action,id}=button.dataset;
  if(action==='court')courtForm(unit(id));
  if(action==='remove')removeBlock(data.blocks.find(b=>b.id===id));
  if(action==='pay')confirmPayment(payments.find(b=>b.id===id));
};
$('add').onclick=async()=>{
  if(tab==='courts')return courtForm();
  if(tab==='blocks')return blockForm();
  try{await refresh();message('Daftar pembayaran diperbarui.')}catch(e){message(e.message,true)}
};
