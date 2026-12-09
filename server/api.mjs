const rupiahRates = { voli: 75000, padel: 160000, badminton: 50000 };
const uid = () => crypto.randomUUID().replaceAll("-", "");
// Accepts 08…, 62…, +62… and WhatsApp JIDs such as 62…@s.whatsapp.net.
const phoneNumber = value => String(value ?? "").split("@")[0].replace(/\D/g, "").replace(/^0/, "62");
const json = (data, status = 200) => Response.json(data, { status, headers: {"Cache-Control":"no-store"} });
const PAY_MS = 15 * 60000, REVIEW_MS = 2 * 3600000, REVIEW_MIN_MS = 15 * 60000;
const ADMIN_LOGIN_MS = 5 * 60000, ADMIN_SESSION_MS = 12 * 3600000;
const sha256 = async text => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)))].map(b => b.toString(16).padStart(2, "0")).join("");
const hhmm = m => [Math.floor(m/60),m%60].map(n=>String(n).padStart(2,"0")).join(".");
const rupiah = v => "Rp"+Number(v).toLocaleString("id-ID");
const dayText = d => new Date(d+"T12:00:00+07:00").toLocaleDateString("id-ID",{weekday:"long",day:"numeric",month:"long",year:"numeric",timeZone:"Asia/Jakarta"});
const slotText = b => b.courtName+" · "+dayText(b.day)+" · "+hhmm(b.start)+"–"+hhmm(b.end)+" WIB";
// Outbound WhatsApp through RJS Gateway. Never throws: callers report the result instead.
const redact = value => String(value).replace(/\d{6,}/g, digits => digits.slice(0, 4) + "…").slice(0, 300);
async function postWhatsApp(env, payload) {
  const response = await fetch(env.RJS_SEND_URL || "https://rjsgateway.pstx.my.id/api/send/number", {
    method:"POST", headers:{"Content-Type":"application/json","x-api-key":String(env.RJS_API_KEY).trim()},
    body:JSON.stringify(payload), signal:AbortSignal.timeout(15000),
  });
  const raw = await response.text();
  let result = {};
  try { result = JSON.parse(raw); } catch {}
  if (response.ok && result.success === true) return { sent:true };
  // Log the gateway's whole answer (numbers masked) so a vague error can still be diagnosed.
  console.error("RJS Gateway HTTP " + response.status + (payload.mediaUrl ? " (dengan media)" : "") + ": " + redact(raw || "(kosong)"));
  return { sent:false, reason:String(result.message || result.error || "Gateway membalas HTTP " + response.status + ".") };
}
async function sendWhatsApp(env, nomor, teks, mediaUrl) {
  if (!env.RJS_API_KEY) return { sent:false, reason:"RJS_API_KEY belum diatur." };
  const payload = { sender:(env.RJS_SENDER || "hava").trim(), nomor, teks };
  try {
    if (mediaUrl) {
      const withMedia = await postWhatsApp(env, { ...payload, mediaUrl });
      if (withMedia.sent) return withMedia;
      // The text still matters more than the picture: retry once with the QRIS link in the message.
      return await postWhatsApp(env, { ...payload, teks: teks + "\n\nQRIS: " + mediaUrl });
    }
    return await postWhatsApp(env, payload);
  } catch (error) {
    console.error("RJS Gateway tidak dapat dihubungi:", error.message);
    return { sent:false, reason:"Gateway tidak dapat dihubungi." };
  }
}
class ApiError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
function requireValue(condition, status, message) {
  if (!condition) throw new ApiError(status, message);
}
async function authorized(request, secret) {
  if (!secret) return false;
  const digest = s => crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  const [a,b] = await Promise.all([digest(request.headers.get("Authorization") || ""), digest("Bearer " + secret)]);
  const left = new Uint8Array(a), right = new Uint8Array(b);
  return left.reduce((diff, n, i) => diff | (n ^ right[i]), 0) === 0;
}
async function verifyHava(request, raw, secret, now) {
  const ts=request.headers.get("X-Sela-Timestamp") || "";
  const signature=request.headers.get("X-Sela-Signature") || "";
  if (!secret || !/^\d{10}$/.test(ts) || Math.abs(now/1000-Number(ts))>300 ||
      !/^sha256=[0-9a-f]{64}$/.test(signature)) return false;
  const encoder=new TextEncoder();
  const key=await crypto.subtle.importKey("raw",encoder.encode(secret),{name:"HMAC",hash:"SHA-256"},false,["verify"]);
  const bytes=Uint8Array.from(signature.slice(7).match(/../g),hex=>parseInt(hex,16));
  return crypto.subtle.verify("HMAC",key,bytes,encoder.encode(ts+"."+raw));
}
export async function api(request, env, catalog, ctx) {
  const url = new URL(request.url), path = url.pathname, db = env.DB;
  const now = Date.now(), demo = env.BOOKING_DEMO === "1";
  const stmt = (sql, ...args) => db.prepare(sql).bind(...args);
  const all = async (sql, ...args) => (await stmt(sql, ...args).all()).results;
  const one = (sql, ...args) => stmt(sql, ...args).first();
  const run = (sql, ...args) => stmt(sql, ...args).run();
  const today = new Date(now + 7*3600000).toISOString().slice(0,10);
  // Customers may book today and the next BOOKING_DAYS-1 days (default 7 dates in total).
  const bookingDays = Math.max(1, Math.floor(Number(env.BOOKING_DAYS)) || 7);
  const lastDay = new Date(now + 7*3600000 + (bookingDays-1)*86400000).toISOString().slice(0,10);
  const alive = "(state='booked' OR (state IN ('wa','payment','review') AND expires>?))";
  const visible = b => !["booked","rejected"].includes(b.state) && b.expires <= now ? "expired" : b.state;
  const background = task => ctx?.waitUntil ? ctx.waitUntil(task) : task;
  const weekdayBit = daySql => `(1 << CAST(strftime('%w', ${daySql}) AS INTEGER))`;
  const appliesOn = daySql => `${daySql} >= first_day AND (last_day IS NULL OR ${daySql} <= last_day) AND (weekday_mask & ${weekdayBit(daySql)}) != 0`;
  const findBlock = `SELECT start,end FROM court_blocks, (SELECT ? AS requested_day)
    WHERE court=? AND demo=? AND ${appliesOn("requested_day")}`;
  const orderSelect = "SELECT b.*, c.name AS courtName FROM bookings b JOIN courts c ON c.id=b.court";
  const qrisPath = async () => { const row = await one("SELECT updated FROM settings WHERE key='qris'"); return row ? "/api/qris?v="+row.updated : null; };
  // File-like URL for gateways that only fetch media whose path ends in an image extension.
  const qrisFile = async () => {
    const row = await one("SELECT updated, json_extract(value,'$.type') AS type FROM settings WHERE key='qris'");
    return row ? "/api/qris/"+row.updated+"."+({"image/jpeg":"jpg","image/webp":"webp"}[row.type] || "png") : null;
  };
  // Free launch period, set from admin: bookings whose play date (WIB) falls in [from, to] for the chosen units cost Rp0
  // and skip payment after WhatsApp verification. Decided once when a booking is made; later changes never touch it.
  const promoSetting = async () => { const row = await one("SELECT value FROM settings WHERE key='promo'"); return row ? JSON.parse(row.value) : null; };
  const promoFree = (promo, court, day) => !!promo?.enabled && day >= promo.from && day <= promo.to && (!promo.courts || promo.courts.includes(court));
  async function view(b) {
    const state = visible(b);
    return { id:b.id, court:b.court, courtName:b.courtName, day:b.day, start:b.start, end:b.end, amount:b.amount, expires:b.expires, state,
      demo:!!b.demo, ...(state==="wa" && {otp:b.otp, waNumber:env.WA_NUMBER || ""}),
      ...(state==="payment" && {price:b.amount-b.code, code:b.code, qris:await qrisPath(),
        instructions: b.demo ? "Simulasikan pembayaran untuk mencoba konfirmasi booking." : env.PAYMENT_INSTRUCTIONS || ""}),
      ...(state==="rejected" && {note:b.note || ""}) };
  }
  // Unique code (Rp1–999) added to the price so a manual bank statement check can match the transfer.
  async function uniqueCode(b) {
    const pending = new Set((await all("SELECT amount FROM bookings WHERE state IN ('payment','review') AND expires>? AND demo=?",now,b.demo)).map(r=>r.amount));
    for (let i = 0; i < 100; i++) { const code = 1 + Math.floor(Math.random()*999); if (!pending.has(b.amount+code)) return code; }
    return 1 + Math.floor(Math.random()*999);
  }
  async function startPayment(b) {
    const code = await uniqueCode(b);
    return (await run("UPDATE bookings SET state='payment',expires=?,code=?,amount=amount+? WHERE id=? AND state='wa' AND expires>?",now+PAY_MS,code,code,b.id,now)).meta.changes;
  }
  // Verified WhatsApp: free bookings are confirmed straight away, others move on to payment.
  async function verify(b) {
    if (b.amount !== 0) return startPayment(b);
    return (await run("UPDATE bookings SET state='booked',reference=? WHERE id=? AND state='wa' AND expires>?","gratis:"+b.id,b.id,now)).meta.changes;
  }
  async function notifyVerified(id, origin) {
    const b = await one(orderSelect+" WHERE b.id=?",id);
    if (b.amount !== 0) return notifyPayment(id, origin);
    return sendWhatsApp(env, b.phone, "✅ Verifikasi berhasil! Booking *"+b.id+"* sudah terkonfirmasi.\n\nHalo "+b.name+", jadwal bermainmu:\n"+slotText(b)+
      "\n\nBooking ini *GRATIS* selama promo Cendana Sports Center, jadi tidak perlu melakukan pembayaran. Sampai jumpa di lapangan!");
  }
  async function notifyPayment(id, origin) {
    const b = await one(orderSelect+" WHERE b.id=?",id), qris = await qrisFile();
    return sendWhatsApp(env, b.phone, "✅ Verifikasi berhasil! Silakan kembali ke aplikasi Cendana Sports Center untuk melanjutkan pembayaran.\n\nHalo "+b.name+", booking *"+b.id+"*:\n"+slotText(b)+
      "\n\nSilakan bayar tepat *"+rupiah(b.amount)+"* ("+rupiah(b.amount-b.code)+" + kode unik "+b.code+")"+(qris ? " dengan scan QRIS terlampir" : "")+
      " dalam 15 menit. Nominal yang persis sama memudahkan kami mencocokkan pembayaranmu.\n\nSetelah membayar, tekan *Saya sudah bayar* di halaman booking.", qris && origin+qris);
  }
  function checkDay(day) {
    requireValue(typeof day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isFinite(Date.parse(day)) && new Date(day).toISOString().startsWith(day) && day >= today,400,"Pilih tanggal hari ini atau setelahnya.");
    requireValue(day <= lastDay,400,"Booking hanya dibuka sampai "+dayText(lastDay)+".");
  }
  try {
    const post = request.method === "POST";
    requireValue(post || request.method === "GET",405,"Metode tidak tersedia.");
    // Superadmin: ADMIN_KEY. Admin: a session from a WhatsApp login by a number the superadmin registered.
    let role=null, adminName="Superadmin", session=null;
    if (path.startsWith("/api/admin/")) {
      if (await authorized(request,env.ADMIN_KEY)) role="super";
      else {
        const token=(request.headers.get("Authorization") || "").replace(/^Bearer /,"");
        session=/^[a-f0-9]{32}$/.test(token) ? await one("SELECT s.id,a.name FROM admin_sessions s JOIN admins a ON a.id=s.admin WHERE s.secret=? AND s.expires>?",await sha256(token),now) : null;
        if (session) { role="admin"; adminName=session.name; }
      }
      requireValue(role,403,"Kunci admin tidak sesuai, sesi login sudah berakhir, atau belum dikonfigurasi.");
      if (path.startsWith("/api/admin/admins")) requireValue(role==="super",403,"Menu admin hanya untuk superadmin.");
      if (path.startsWith("/api/admin/customers")) requireValue(role==="super",403,"Data pelanggan hanya untuk superadmin.");
    }
    const waHook=path==="/api/webhooks/whatsapp";
    if (path==="/api/webhooks/payment") requireValue(await authorized(request,env.PAYMENT_WEBHOOK_KEY),403,"Kredensial webhook tidak sesuai.");
    let body = {};
    if (post) {
      const raw=await request.text();
      if (waHook && !await verifyHava(request,raw,env.WA_WEBHOOK_KEY,now)) {
        // Unsigned or mis-signed requests are not trusted, so they never get a WhatsApp reply.
        const ts=Number(request.headers.get("X-Sela-Timestamp"));
        console.warn("WA webhook ditolak:",JSON.stringify({secret:!!env.WA_WEBHOOK_KEY,timestamp:Number.isFinite(ts)&&ts>0?Math.round(now/1000-ts)+" detik":"tidak ada",
          signature:/^sha256=[0-9a-f]{64}$/.test(request.headers.get("X-Sela-Signature") || "")?"format benar, nilai tidak cocok":"tidak ada/format salah"}));
        throw new ApiError(403,"Tanda tangan atau timestamp gateway tidak sesuai.");
      }
      try { body = JSON.parse(raw); } catch { throw new ApiError(400,"Data JSON tidak valid."); }
      requireValue(body && typeof body==="object" && !Array.isArray(body),400,"Data tidak valid.");
    }
    if (!post && (path === "/api/catalog" || path === "/api/admin/manage")) {
      if (!await one("SELECT id FROM courts WHERE id=?",catalog.courts[0].id)) {
        await db.batch(catalog.courts.map(c => stmt("INSERT OR IGNORE INTO courts(id,sport,name,rate) VALUES(?,?,?,?)", c.id,c.sportId,c.name,rupiahRates[c.sportId])));
      }
      if (path === "/api/admin/manage") return json({
        sports: catalog.sports, courts: await all("SELECT * FROM courts ORDER BY rowid"), qris: await qrisPath(), promo: await promoSetting(), today, role, adminName,
        blocks: await all("SELECT * FROM court_blocks WHERE demo=? AND (last_day IS NULL OR last_day>=?) ORDER BY first_day,start",Number(demo),today),
      });
      const promo=await promoSetting();
      return json({sports:catalog.sports,courts:await all("SELECT * FROM courts WHERE active=1 ORDER BY rowid"),today,lastDay,demo,opening:7*60,closing:22*60,interval:30,
        promo:promo?.enabled && promo.to>=today && promo.from<=lastDay ? {from:promo.from,to:promo.to,courts:promo.courts} : null});
    }
    if (!post && path === "/api/schedule") {
      const court=url.searchParams.get("court"), day=url.searchParams.get("day");
      checkDay(day);
      requireValue(await one("SELECT id FROM courts WHERE id=? AND active=1",court),404,"Unit lapangan tidak ditemukan.");
      return json(await all(`SELECT start,end,CASE state WHEN 'booked' THEN 'booked' ELSE 'held' END AS status
        FROM bookings WHERE court=? AND day=? AND demo=? AND ${alive}
        UNION ALL SELECT start,end,'blocked' FROM (${findBlock}) ORDER BY start`,
        court,day,Number(demo),now,day,court,Number(demo)));
    }
    if (path === "/api/admin-login") {
      if (post) {
        // Reverse OTP: the page shows a code; the admin sends it from a registered WhatsApp number.
        requireValue(/^\d{8,15}$/.test(env.WA_NUMBER || "") && env.WA_WEBHOOK_KEY,503,"Login WhatsApp belum dapat dipakai. Gunakan kunci admin.");
        const phone=phoneNumber(body.phone);
        requireValue(/^62[1-9]\d{7,12}$/.test(phone),400,"Masukkan nomor WhatsApp Indonesia.");
        // The code is only shown to registered admin numbers.
        requireValue(await one("SELECT id FROM admins WHERE phone=?",phone),404,"Nomor WhatsApp ini tidak terdaftar sebagai admin.");
        await run("DELETE FROM admin_sessions WHERE expires<=?",now);
        const token=uid(), otp="SMA-"+uid().slice(0,12).toUpperCase();
        await run("INSERT INTO admin_sessions(id,secret,otp,admin,expires,phone) VALUES(?,?,?,NULL,?,?)",uid(),await sha256(token),otp,now+ADMIN_LOGIN_MS,phone);
        return json({token,otp,waNumber:env.WA_NUMBER,expires:now+ADMIN_LOGIN_MS},201);
      }
      const token=(request.headers.get("Authorization") || "").replace(/^Bearer /,"");
      const row=/^[a-f0-9]{32}$/.test(token) ? await one("SELECT s.expires,a.name FROM admin_sessions s LEFT JOIN admins a ON a.id=s.admin WHERE s.secret=?",await sha256(token)) : null;
      if (!row || row.expires<=now) return json({state:"expired"});
      return json(row.name ? {state:"ok",name:row.name} : {state:"wait",expires:row.expires});
    }
    if (post && path === "/api/bookings") {
      const {court,day,start,end}=body;
      requireValue(typeof court==="string" && court.length<=64,400,"Pilih unit lapangan.");
      const name=typeof body.name==="string" ? body.name.trim() : "", phone=phoneNumber(body.phone);
      checkDay(day);
      requireValue(Number.isInteger(start) && Number.isInteger(end) && start%30===0 && end%30===0 && start>=420 && end<=1320 && end>start && end-start<=240,400,"Pilih durasi 30 menit sampai 4 jam dalam jam operasional.");
      requireValue(Date.parse(day+"T00:00:00+07:00")+start*60000>now,400,"Jam mulai sudah lewat.");
      requireValue(name.length>=2 && name.length<=100 && /^62[1-9]\d{7,12}$/.test(phone),400,"Periksa nama dan nomor WhatsApp Indonesia.");
      const unit=await one("SELECT * FROM courts WHERE id=?",court);
      requireValue(unit?.active,409,"Unit lapangan sedang tidak tersedia.");
      requireValue(body.expectedRate===undefined || body.expectedRate===unit.rate,409,"Tarif lapangan berubah. Pilih Ubah jadwal untuk melihat harga terbaru.");
      requireValue(demo || (/^\d{8,15}$/.test(env.WA_NUMBER || "") && env.WA_WEBHOOK_KEY && (env.PAYMENT_INSTRUCTIONS || await qrisPath()) && (env.ADMIN_KEY || env.PAYMENT_WEBHOOK_KEY)),503,"Booking belum dibuka. Pengelola perlu mengatur WhatsApp dan pembayaran.");
      // One active booking per play date for each WhatsApp number and each browser (cookie, with localStorage as backup).
      const cookieDevice=/(?:^|;\s*)sm_device=([A-Za-z0-9-]{16,64})/.exec(request.headers.get("Cookie") || "")?.[1] || null;
      const bodyDevice=typeof body.device==="string" && /^[A-Za-z0-9-]{16,64}$/.test(body.device) ? body.device : null;
      const device=cookieDevice || bodyDevice || uid();
      const sameCustomer=`day=? AND demo=? AND (phone=? OR device IN (?,?)) AND ${alive}`;
      const customer=[day,Number(demo),phone,device,bodyDevice,now];
      const limitMessage="Nomor WhatsApp atau perangkat ini sudah punya booking untuk "+dayText(day)+". Satu booking per hari; buka Booking saya untuk melihatnya.";
      requireValue(!await one("SELECT 1 FROM bookings WHERE "+sameCustomer,...customer),409,limitMessage);
      const id="SM-"+uid().slice(0,12).toUpperCase(), token=uid(), otp="SMV-"+uid().slice(0,12).toUpperCase();
      const charge=promoFree(await promoSetting(),court,day) ? 0 : 1;
      const result=await run(`INSERT INTO bookings(id,token,court,day,start,end,name,phone,otp,state,expires,amount,demo,device)
        SELECT ?,?,id,?,?,?,?,?,?,'wa',?,rate * ? / 60 * ?,?,? FROM courts WHERE id=? AND active=1 AND rate=?
        AND NOT EXISTS (SELECT 1 FROM bookings WHERE court=? AND day=? AND demo=? AND start<? AND end>? AND ${alive})
        AND NOT EXISTS (${findBlock} AND start<? AND end>?)
        AND NOT EXISTS (SELECT 1 FROM bookings WHERE ${sameCustomer})`,
        id,token,day,start,end,name,phone,otp,now+300000,end-start,charge,Number(demo),device,court,unit.rate,
        court,day,Number(demo),end,start,now,day,court,Number(demo),end,start,...customer);
      if (result.meta.changes!==1) requireValue(!await one("SELECT 1 FROM bookings WHERE "+sameCustomer,...customer),409,limitMessage);
      requireValue(result.meta.changes===1,409,"Unit atau jam ini sudah tidak tersedia. Pilih jadwal lain.");
      const created=json({token,device,...await view(await one(orderSelect+" WHERE b.id=?",id))},201);
      created.headers.append("Set-Cookie","sm_device="+device+"; Path=/api/; Max-Age=31536000; HttpOnly; SameSite=Lax"+(url.protocol==="https:"?"; Secure":""));
      return created;
    }
    if (path === "/api/booking" || path === "/api/booking/paid" || path.startsWith("/api/demo/")) {
      const token=(request.headers.get("Authorization") || "").replace(/^Bearer /,"");
      const b=await one(orderSelect+" WHERE b.token=?",token);
      requireValue(b,404,"Booking tidak ditemukan di perangkat ini.");
      if (!post && path==="/api/booking") return json(await view(b));
      if (post && path==="/api/booking/paid") {
        // Customer says the transfer is done: hold the slot while the admin checks the bank statement.
        const startsAt=Date.parse(b.day+"T00:00:00+07:00")+b.start*60000;
        const until=Math.min(now+REVIEW_MS,Math.max(startsAt,now+REVIEW_MIN_MS));
        const changed=(await run("UPDATE bookings SET state='review',expires=? WHERE id=? AND state='payment' AND expires>?",until,b.id,now)).meta.changes;
        if (!changed) requireValue(b.state==="review",409,"Waktu pembayaran sudah habis. Hubungi pengelola jika sudah membayar.");
        return json(await view(await one(orderSelect+" WHERE b.id=?",b.id)));
      }
      requireValue(post && demo && b.demo,403,"Simulasi tidak tersedia.");
      const wa=path==="/api/demo/whatsapp";
      requireValue(wa || path==="/api/demo/payment",404,"Halaman tidak ditemukan.");
      if (wa) await verify(b);
      else await run("UPDATE bookings SET state='booked' WHERE id=? AND state IN ('payment','review') AND expires>?",b.id,now);
      return json(await view(await one(orderSelect+" WHERE b.id=?",b.id)));
    }
    if (post && path==="/api/webhooks/whatsapp") {
      if (body.sender!=="hava") console.warn("WA webhook: sender bukan hava:",String(body.sender).slice(0,20));
      requireValue(body.sender==="hava",403,"Agent WhatsApp tidak sesuai.");
      const from=phoneNumber(body.from), text=String(body.text ?? "").trim().toUpperCase();
      // Every message from the verified gateway gets an answer so the customer knows what happened.
      const reply=async (status,message,teks)=>{
        console.warn("WA webhook:",message);
        if (from) await background(sendWhatsApp(env,from,teks));
        throw new ApiError(status,message);
      };
      if (!from || !text) await reply(400,"Data pengirim atau isi pesan tidak terbaca (field: "+Object.keys(body).join(",")+").",
        "❌ Verifikasi gagal: pesan kamu tidak terbaca. Kirim ulang kode verifikasi persis seperti yang tampil di aplikasi Cendana Sports Center.");
      if (text.startsWith("SMA-")) {
        const login=await one("SELECT id,admin,expires,phone FROM admin_sessions WHERE otp=?",text);
        if (!login || (!login.admin && login.expires<=now)) await reply(404,"Kode login admin tidak dikenal atau kedaluwarsa.",
          "❌ Login admin gagal: kode tidak dikenali atau sudah kedaluwarsa. Buka lagi halaman Area pengelola dan kirim kode yang baru.");
        if (login.phone && login.phone!==from) await reply(403,"Nomor pengirim berbeda dengan nomor login.",
          "❌ Login admin gagal: kode ini dibuat untuk nomor WhatsApp lain. Kirim kode dari nomor yang kamu masukkan di halaman login.");
        const admin=await one("SELECT id,name FROM admins WHERE phone=?",from);
        if (!admin) await reply(403,"Nomor pengirim bukan admin terdaftar.",
          "❌ Login admin gagal: nomor WhatsApp ini belum terdaftar sebagai admin Cendana Sports Center. Minta superadmin untuk mendaftarkan nomormu.");
        if (login.admin) {
          if (login.admin!==admin.id) await reply(409,"Kode login sudah dipakai nomor lain.","❌ Login admin gagal: kode ini sudah dipakai. Buka lagi halaman Area pengelola untuk kode baru.");
          await background(sendWhatsApp(env,from,"✅ Kode ini sudah dipakai untuk login. Silakan kembali ke halaman Area pengelola."));
          return json({accepted:true});
        }
        const changed=(await run("UPDATE admin_sessions SET admin=?,expires=? WHERE id=? AND admin IS NULL AND expires>?",admin.id,now+ADMIN_SESSION_MS,login.id,now)).meta.changes;
        if (!changed) await reply(409,"Kode login admin sudah dipakai.","❌ Login admin gagal: kode ini sudah dipakai atau kedaluwarsa. Buka lagi halaman Area pengelola untuk kode baru.");
        await background(sendWhatsApp(env,from,"✅ Login admin berhasil. Halo "+admin.name+", silakan kembali ke halaman Area pengelola Cendana Sports Center.\n\nSesi berlaku 12 jam. Jika ini bukan kamu, segera hubungi superadmin."));
        return json({accepted:true});
      }
      const b=await one(orderSelect+" WHERE b.otp=? AND b.demo=0",text);
      if (!b) await reply(404,"Kode verifikasi tidak dikenal.",
        "❌ Verifikasi gagal: kode *"+text.slice(0,20)+"* tidak dikenali. Pastikan kode yang dikirim sama persis dengan yang tampil di aplikasi Cendana Sports Center.");
      if (b.phone!==from) await reply(404,"Nomor pengirim tidak cocok dengan nomor booking.",
        "❌ Verifikasi gagal: nomor WhatsApp ini berbeda dengan nomor yang diisi saat booking. Kirim kode dari nomor yang kamu daftarkan, atau buat booking baru dengan nomor ini.");
      if (b.state==="wa") {
        if (await verify(b)) { await background(notifyVerified(b.id,url.origin)); return json({accepted:true}); }
        Object.assign(b,await one("SELECT state,expires FROM bookings WHERE id=?",b.id));
      }
      if (b.state==="booked" || (["payment","review"].includes(b.state) && b.expires>now)) {
        await background(sendWhatsApp(env,from,"✅ Nomor ini sudah terverifikasi untuk booking *"+b.id+"*. Silakan kembali ke aplikasi Cendana Sports Center untuk melanjutkan."));
        return json({accepted:true});
      }
      await reply(409,"Waktu verifikasi habis.",
        "⌛ Verifikasi gagal: waktu verifikasi 5 menit untuk booking *"+b.id+"* sudah habis dan slot dilepas. Silakan buat booking baru di aplikasi Cendana Sports Center.");
    }
    if (post && (path==="/api/webhooks/payment" || path==="/api/admin/confirm")) {
      const b=await one("SELECT * FROM bookings WHERE id=? AND demo=0",String(body.id || ""));
      requireValue(b,404,"Booking tidak ditemukan.");
      const manual=path==="/api/admin/confirm";
      // The admin may confirm from the bank statement without a transaction reference.
      const reference=manual ? (typeof body.reference==="string" && body.reference.trim() || "admin:"+b.id) : body.reference;
      requireValue(body.status==="paid" && body.amount===b.amount && typeof reference==="string" && reference.trim().length>0 && reference.length<=160,400,"Jumlah, status, atau referensi pembayaran tidak sesuai.");
      if (b.state==="booked" && b.reference===reference) return json({accepted:true});
      let changes;
      try {
        changes=(await run("UPDATE bookings SET state='booked',reference=? WHERE id=? AND state IN ('payment','review') AND expires>?",reference,b.id,now)).meta.changes;
      } catch (e) { if (!String(e).includes("UNIQUE")) throw e; throw new ApiError(409,"Referensi pembayaran sudah digunakan."); }
      if (!changes) {
        const current=await one("SELECT state,reference FROM bookings WHERE id=?",b.id);
        requireValue(current.state==="booked" && current.reference===reference,409,"Perlu rekonsiliasi. Periksa pembayaran dan ketersediaan sebelum mengembalikan dana.");
        return json({accepted:true});
      }
      const done=await one(orderSelect+" WHERE b.id=?",b.id);
      const notice=sendWhatsApp(env,done.phone,"Pembayaran booking *"+done.id+"* sudah kami terima. ✅\n\n"+slotText(done)+"\nTotal "+rupiah(done.amount)+
        "\n\nSampai jumpa di lapangan!");
      if (!manual) { await background(notice); return json({accepted:true}); }
      return json({accepted:true,notified:await notice});
    }
    if (post && path==="/api/admin/reject") {
      const reason=typeof body.reason==="string" ? body.reason.trim() : "";
      requireValue(reason.length>=3 && reason.length<=300,400,"Tulis alasan penolakan (3–300 karakter).");
      const b=await one(orderSelect+" WHERE b.id=? AND b.demo=0",String(body.id || ""));
      requireValue(b,404,"Booking tidak ditemukan.");
      const changed=(await run("UPDATE bookings SET state='rejected',note=? WHERE id=? AND state IN ('payment','review')",reason,b.id)).meta.changes;
      requireValue(changed===1,409,"Booking ini sudah tidak menunggu pembayaran.");
      const notified=await sendWhatsApp(env,b.phone,"Maaf, pembayaran booking *"+b.id+"* belum dapat kami terima.\n\nAlasan: "+reason+
        "\n\n"+slotText(b)+"\nSlot ini sudah dilepas. Jika kamu sudah membayar, hubungi pengelola dengan menyebut kode booking.");
      return json({rejected:true,notified});
    }
    if (post && path==="/api/admin/qris") {
      const match=/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(typeof body.image==="string" ? body.image : "");
      requireValue(match && match[2].length<=1000000,400,"Unggah gambar PNG, JPG, atau WebP maksimal 700 KB.");
      await run("INSERT INTO settings(key,value,updated) VALUES('qris',?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated=excluded.updated",
        JSON.stringify({type:match[1],data:match[2]}),now);
      return json({qris:await qrisPath()});
    }
    if (!post && (path==="/api/qris" || /^\/api\/qris\/\d+\.(png|jpg|webp)$/.test(path))) {
      const row=await one("SELECT value FROM settings WHERE key='qris'");
      requireValue(row,404,"QRIS belum diunggah.");
      const {type,data}=JSON.parse(row.value);
      return new Response(Uint8Array.from(atob(data),c=>c.charCodeAt(0)),{headers:{"Content-Type":type,"Cache-Control":"public, max-age=86400","X-Content-Type-Options":"nosniff"}});
    }
    if (post && (path==="/api/admin/courts" || path==="/api/admin/courts/update")) {
      const name=typeof body.name==="string" ? body.name.trim() : "";
      const {sport,rate}=body;
      const active=body.active ?? true;
      requireValue(typeof active==="boolean" && catalog.sports.some(s=>s.id===sport) && name.length>=2 && name.length<=60 && Number.isInteger(rate) && rate>=1000 && rate<=10000000 && rate%2===0,400,"Periksa nama, kategori, status, dan tarif per jam (kelipatan Rp2).");
      if (path.endsWith("/update")) {
        requireValue(typeof body.id==="string" && await one("SELECT id FROM courts WHERE id=?",body.id),404,"Unit lapangan tidak ditemukan.");
        const result=await run("UPDATE OR IGNORE courts SET sport=?,name=?,rate=?,active=? WHERE id=?",sport,name,rate,Number(active),body.id);
        requireValue(result.meta.changes===1,409,"Nama unit ini sudah digunakan.");
        return json({updated:true});
      }
      const result=await run("INSERT OR IGNORE INTO courts(id,sport,name,rate,active) VALUES(?,?,?,?,?)",uid(),sport,name,rate,Number(active));
      requireValue(result.meta.changes===1,409,"Nama unit ini sudah digunakan.");
      return json({created:true},201);
    }
    if (post && path==="/api/admin/promo") {
      const {enabled,from,to}=body, courts=body.courts ?? null;
      const isDay=d=>typeof d==="string" && /^\d{4}-\d{2}-\d{2}$/.test(d) && Number.isFinite(Date.parse(d)) && new Date(d).toISOString().startsWith(d);
      requireValue(typeof enabled==="boolean" && isDay(from) && isDay(to) && from<=to,400,"Isi tanggal mulai dan tanggal akhir gratis (tanggal akhir tidak boleh sebelum tanggal mulai).");
      requireValue(courts===null || (Array.isArray(courts) && courts.length>0 && courts.length<=200 && courts.every(c=>typeof c==="string")),400,"Pilih minimal satu unit lapangan, atau pilih semua lapangan.");
      if (courts) {
        const known=new Set((await all("SELECT id FROM courts")).map(c=>c.id));
        requireValue(courts.every(c=>known.has(c)),404,"Unit lapangan tidak ditemukan.");
      }
      const value={enabled,from,to,courts:courts && [...new Set(courts)]};
      await run("INSERT INTO settings(key,value,updated) VALUES('promo',?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated=excluded.updated",JSON.stringify(value),now);
      return json({promo:value});
    }
    if (!post && path==="/api/admin/schedule") {
      // Every unit's day for the console: live and confirmed bookings (with customer) plus admin blocks; 30 days back to the last bookable date.
      const day=url.searchParams.get("day"), firstDay=new Date(now+7*3600000-30*86400000).toISOString().slice(0,10);
      requireValue(typeof day==="string" && /^\d{4}-\d{2}-\d{2}$/.test(day) && new Date(day).toISOString().startsWith(day),400,"Pilih tanggal.");
      requireValue(day>=firstDay && day<=lastDay,400,"Jadwal bisa dilihat dari "+dayText(firstDay)+" sampai "+dayText(lastDay)+".");
      const bookings=(await all(`SELECT id,court,start,end,state,expires,name,phone,amount,code FROM bookings
        WHERE day=? AND demo=? AND ${alive} ORDER BY start`,day,Number(demo),now)).map(b=>({...b,state:visible(b)}));
      const blocks=await all(`SELECT id,court,start,end,weekly FROM court_blocks, (SELECT ? AS requested_day) WHERE demo=? AND ${appliesOn("requested_day")} ORDER BY start`,day,Number(demo));
      return json({day,firstDay,lastDay,today,courts:await all("SELECT id,sport,name,active FROM courts ORDER BY rowid"),bookings,blocks});
    }
    if (!post && path==="/api/admin/customers") {
      // A customer is a WhatsApp number. Verified = sent the code at least once (a booking left 'wa'); booked = at least one confirmed booking.
      return json(await all(`SELECT phone,
          (SELECT name FROM bookings n WHERE n.phone=b.phone AND n.demo=b.demo ORDER BY n.rowid DESC LIMIT 1) AS name,
          COUNT(*) AS attempts, SUM(state!='wa') AS verified, SUM(state='booked') AS booked,
          SUM(state='booked' AND amount=0) AS free, COALESCE(SUM(CASE WHEN state='booked' THEN amount END),0) AS paid,
          MAX(day) AS lastDay, MAX(rowid) AS seq
        FROM bookings b WHERE demo=? GROUP BY phone ORDER BY seq DESC LIMIT 2000`,Number(demo)));
    }
    if (!post && path==="/api/admin/customers/history") {
      const phone=phoneNumber(url.searchParams.get("phone"));
      requireValue(/^62[1-9]\d{7,12}$/.test(phone),400,"Nomor WhatsApp tidak valid.");
      return json((await all(orderSelect+" WHERE b.phone=? AND b.demo=? ORDER BY b.rowid DESC LIMIT 200",phone,Number(demo)))
        .map(b=>({id:b.id,court:b.courtName,day:b.day,start:b.start,end:b.end,name:b.name,amount:b.amount,code:b.code,state:visible(b),verified:b.state!=="wa",note:b.note||""})));
    }
    if (!post && path==="/api/admin/admins") return json(await all("SELECT id,name,phone,created FROM admins ORDER BY created"));
    if (post && path==="/api/admin/admins") {
      const name=typeof body.name==="string" ? body.name.trim() : "", phone=phoneNumber(body.phone);
      requireValue(name.length>=2 && name.length<=60 && /^62[1-9]\d{7,12}$/.test(phone),400,"Periksa nama admin (2–60 karakter) dan nomor WhatsApp Indonesia.");
      const result=await run("INSERT OR IGNORE INTO admins(id,name,phone,created) VALUES(?,?,?,?)",uid(),name,phone,now);
      requireValue(result.meta.changes===1,409,"Nomor WhatsApp ini sudah terdaftar sebagai admin.");
      return json({created:true},201);
    }
    if (post && path==="/api/admin/admins/remove") {
      requireValue(typeof body.id==="string",400,"Pilih admin.");
      await run("DELETE FROM admin_sessions WHERE admin=?",body.id);
      requireValue((await run("DELETE FROM admins WHERE id=?",body.id)).meta.changes===1,404,"Admin tidak ditemukan.");
      return json({removed:true});
    }
    if (post && path==="/api/admin/logout") {
      if (session) await run("DELETE FROM admin_sessions WHERE id=?",session.id);
      return json({loggedOut:true});
    }
    if (post && path==="/api/admin/blocks") {
      const {court,start,end,firstDay,weekly}=body;
      checkDay(firstDay);
      requireValue(typeof weekly==="boolean" && Number.isInteger(start) && Number.isInteger(end) &&
        start>=0 && start<end && end<=1440,400,"Periksa jam mulai dan selesai pada hari yang sama.");
      requireValue(typeof court==="string" && await one("SELECT id FROM courts WHERE id=?",court),404,"Unit lapangan tidak ditemukan.");
      const lastDay=weekly ? (body.lastDay || null) : firstDay;
      if (lastDay!==null) {
        checkDay(lastDay);
        requireValue(lastDay>=firstDay,400,"Tanggal akhir harus sama atau setelah tanggal mulai.");
      }
      const firstWeekday=new Date(firstDay).getUTCDay();
      const weekdays=weekly ? body.weekdays : [firstWeekday];
      requireValue(Array.isArray(weekdays) && weekdays.length>0 && weekdays.every(d=>Number.isInteger(d) && d>=0 && d<=6),400,"Pilih minimal satu hari pengulangan.");
      const mask=weekdays.reduce((m,d)=>m | (1<<d),0);
      const untilFirst=Math.min(...weekdays.map(d=>(7+d-firstWeekday)%7));
      requireValue(!lastDay || Date.parse(firstDay)+untilFirst*86400000<=Date.parse(lastDay),400,"Rentang tanggal belum mencakup hari yang dipilih.");
      // Any overlapping weekly patterns share a date within the first seven days of their intersection.
      const commonDay="date(max(first_day, ?), '+' || offsets.n || ' days')";
      const result=await run(`WITH offsets(n) AS (VALUES(0),(1),(2),(3),(4),(5),(6))
        INSERT INTO court_blocks(id,court,start,end,first_day,last_day,weekday_mask,weekly,demo)
        SELECT ?,?,?,?,?,?,?,?,?
        WHERE NOT EXISTS (SELECT 1 FROM bookings WHERE court=? AND demo=? AND start<? AND end>?
          AND day BETWEEN ? AND ? AND (? & ${weekdayBit("day")})!=0 AND ${alive})
        AND NOT EXISTS (SELECT 1 FROM court_blocks, offsets WHERE court=? AND demo=? AND start<? AND end>?
          AND (weekday_mask & ? & ${weekdayBit(commonDay)})!=0
          AND ${commonDay} <= min(coalesce(last_day,'9999-12-31'), ?))`,
        uid(),court,start,end,firstDay,lastDay,mask,Number(weekly),Number(demo),
        court,Number(demo),end,start,firstDay,lastDay || "9999-12-31",mask,now,
        court,Number(demo),end,start,mask,firstDay,firstDay,lastDay || "9999-12-31");
      requireValue(result.meta.changes===1,409,"Slot bertabrakan dengan booking atau jadwal terpakai pada unit ini. Periksa hari, jam, dan periode.");
      return json({created:true},201);
    }
    if (post && path==="/api/admin/blocks/remove") {
      requireValue(typeof body.id==="string",400,"Pilih slot terpakai.");
      await run("DELETE FROM court_blocks WHERE id=? AND demo=?",body.id,Number(demo));
      return json({removed:true});
    }
    if (!post && path==="/api/admin/payments") return json(await all(`SELECT b.id,c.name AS court,b.day,b.start,b.end,b.amount,b.code,b.expires,b.state,b.name,b.phone
      FROM bookings b JOIN courts c ON c.id=b.court WHERE b.state IN ('payment','review') AND b.demo=0 AND b.expires>?
      ORDER BY b.state='review' DESC, b.expires`,now));
    throw new ApiError(404,"Alamat tidak ditemukan.");
  } catch(error) {
    if (!(error instanceof ApiError)) console.error("Booking API:",error.message);
    return json({error:error instanceof ApiError ? error.message : "Server sedang terkendala. Coba kembali."},error instanceof ApiError ? error.status : 500);
  }
}
