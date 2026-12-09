export const esc = value => String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const money = v => 'Rp'+Number(v).toLocaleString('id-ID');
export const clock = m => [Math.floor(m/60),m%60].map(n=>String(n).padStart(2,'0')).join('.');
export const dateLabel = value => new Date(value+'T12:00:00+07:00').toLocaleDateString('id-ID',{weekday:'short',day:'numeric',month:'short',year:'numeric',timeZone:'Asia/Jakarta'});
export const today = () => new Date(Date.now()+7*3600000).toISOString().slice(0,10);
export const opt = (value,label) => '<option value="'+esc(value)+'">'+esc(label)+'</option>';
export async function api(path,{body,token}={}){
 const response=await fetch('/api/'+path,{method:body?'POST':'GET',headers:{...(body&&{'Content-Type':'application/json'}),...(token&&{Authorization:'Bearer '+token})},...(body&&{body:JSON.stringify(body)})});
 const result=await response.json();
 if(!response.ok)throw Object.assign(new Error(result.error||'Permintaan gagal. Coba lagi.'),{status:response.status});
 return result;
}
