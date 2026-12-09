# Sela Main — panduan untuk agen

Gunakan bahasa Indonesia, sapa pemilik proyek dengan “Bos”, dan gunakan nama Jarvis untuk diri sendiri. Jalankan perintah di bawah dari folder yang berisi `package.json` dan `wrangler.jsonc`.

## Posisi proyek per 9 Desember 2026

**Alur booking riil sudah berjalan di staging sampai pembayaran dan ACC admin.** Staging melayani [Worker staging](https://sela-main-staging.adisubuh9d.workers.dev/) dan domain [play.rjs.web.id](https://play.rjs.web.id/) dari Worker yang sama. Setiap push ke `main` lolos GitHub Actions: tes API, migrasi D1 remote, lalu deploy.

Hasil uji di staging dari HP Bos:

- **8 Desember 2026:** kode verifikasi yang dikirim lewat WhatsApp diterima webhook Hava dengan tanda tangan HMAC yang valid. Booking berpindah dari `wa` ke `payment` dengan kode unik. QRIS dan nominal tampil di HP. **Saya sudah bayar** memindahkan booking ke `review`, lalu ACC dari `/admin` menjadikannya `booked`.
- **9 Desember 2026:** Bos melaporkan alur sudah berjalan sampai pembayaran, dan RJS Gateway sudah berhasil mengirim pesan keluar setelah perbaikan di sisi gateway. Pesan keluar sebelumnya ditolak `bad-request`. Kunci satu booking per tanggal untuk tiap nomor/perangkat, pilihan 7 tanggal, dan label **Booked** pada jam terisi sudah diterbitkan dan disetujui Bos.

| Bagian | Sudah terbukti di staging | Belum atau masih perlu dibuktikan |
| --- | --- | --- |
| Web pelanggan | Katalog tanpa login, tombol Lihat jadwal dan Booking terpisah, 7 tombol tanggal (hari ini + 6 hari), jam terisi berlabel Booked, slider durasi, riwayat booking di perangkat pemesan. | Uji kunci harian dari dua perangkat dan dua nomor. Tampilan **Dibooking** pada perangkat kedua. |
| Admin | Akses `/admin` dengan ADMIN_KEY, unggah QRIS, daftar Pembayaran, ACC. | Tolak pada booking riil. Tarif, jam operasional, dan QRIS final perlu konfirmasi Bos sebelum dibuka untuk pelanggan. |
| WhatsApp | Webhook masuk Hava dengan HMAC, verifikasi nomor dan kode, perpindahan `wa` ke `payment`. Pesan keluar via RJS Gateway sudah terkirim. | Balasan untuk kode salah, nomor berbeda, dan kedaluwarsa pada WA asli. Diterimanya WA berisi QRIS, ACC, dan Tolak di HP pelanggan perlu dicatat satu per satu. |
| Pembayaran | QRIS statis + kode unik, Saya sudah bayar ke `review`, ACC ke `booked`. | Tolak dan pelepasan slot. Rekonsiliasi pembayaran terlambat. Pembayaran otomatis belum dipilih. |
| Infrastruktur dan klien | Cloudflare Workers + D1, migrasi sampai `0005_admin_login_phone`, deploy otomatis dari `main`. Server lokal dengan SQLite untuk demo dan tes. | Flutter merupakan rencana lanjutan. |

## Kerjakan berikutnya, sesuai urutan

1. **Lengkapi uji negatif di HP.** Kirim kode dari nomor lain, kode salah, dan kode setelah 5 menit; catat balasan WA untuk masing-masing. Kirim ulang kode yang sama dan pastikan waktu bayar tidak bertambah.
2. **Uji Tolak dan notifikasi.** Pada booking kedua, tekan Saya sudah bayar lalu Tolak dengan alasan. Pastikan WA penolakan diterima dan slot kembali kosong. Catat juga WA ACC yang diterima.
3. **Uji kunci harian.** Dengan nomor yang sama, booking kedua di tanggal yang sama harus ditolak; tanggal lain harus bisa. Dari perangkat yang sama dengan nomor lain juga harus ditolak. Pada perangkat kedua, jam yang terisi harus tampil Booked tanpa identitas pemesan.
4. **Konfirmasi data riil dengan Bos.** Tarif per unit, jam operasional, QRIS final, dan teks `PAYMENT_INSTRUCTIONS` jika dipakai. Pertahankan `BOOKING_DEMO=0`. `npm run cf -- secret list` menampilkan secret yang terpasang.
5. **Catat hasil aktual.** Perbarui bagian ini dengan tanggal dan langkah yang terbukti. Jika Bos memilih pembayaran otomatis, minta kontrak providernya sebelum mengerjakan adapter. Ruang lingkup produk ada di [PRD](PRD.md).

## Aturan yang perlu dijaga

- Jadwal memakai WIB. Jam operasional awal 07.00–22.00, interval pelanggan 30 menit, durasi maksimal 4 jam per booking. Dua interval yang bertemu tepat di jam selesai boleh berurutan. Tanggal main hanya hari ini sampai 6 hari ke depan (7 tanggal, `BOOKING_DAYS`).
- Satu nomor WhatsApp dan satu perangkat hanya boleh punya satu booking aktif (`wa`, `payment`, `review`, `booked`) per tanggal main. Booking yang kedaluwarsa atau ditolak membebaskan tanggal itu. Perangkat dikenali dari cookie `sm_device` (HttpOnly) dengan salinan di localStorage; menghapus data browser atau pindah browser bisa melewati kunci perangkat, sedangkan kunci nomor tetap berlaku.
- Status normal bergerak dari `wa` (slot ditahan 5 menit), ke `payment` (15 menit sejak verifikasi, nominal = harga + kode unik Rp1–999, QRIS tampil dan dikirim lewat WA), ke `review` setelah pelanggan menekan Saya sudah bayar (maks. 2 jam atau sampai jam main, minimal 15 menit), lalu `booked` (ACC admin) atau `rejected` (Tolak admin, slot dilepas). ACC dan Tolak mengirim WA melalui RJS Gateway. Slot kedaluwarsa kembali tersedia. Pembayaran terlambat perlu direkonsiliasi agar tidak mengambil slot pemesan berikutnya.
- Promo gratis diatur dari tab **Gratis** di `/admin` (tabel `settings`, key `promo`): rentang **tanggal main**, untuk semua lapangan atau unit terpilih. Gratis ditentukan saat booking dibuat (nominal Rp0): setelah verifikasi WA langsung `booked` tanpa QRIS/ACC. Mengubah atau mematikan periode tidak mengubah booking yang sudah dibuat; kunci harian tetap berlaku.
- Akses `/admin` punya dua peran. **Superadmin** masuk dengan `ADMIN_KEY` dan satu-satunya yang bisa membuka menu **Admin** (tambah/hapus admin: nama + nomor WA). **Admin** masuk lewat **Login pakai WhatsApp**: isi nomor dulu; nomor tidak terdaftar dikembalikan ke katalog, nomor terdaftar baru diberi kode reverse OTP `SMA-…` (5 menit) yang hanya diterima dari nomor itu; sesi 12 jam di tabel `admin_sessions`, tanpa akses ke menu Admin. Menghapus admin langsung mengakhiri sesinya.
- Tab **Jadwal** (semua admin) menampilkan semua unit per tanggal, 30 hari ke belakang sampai tanggal booking terakhir, lengkap dengan nama dan nomor WA pemesan serta blok admin. Tab **Pelanggan** (khusus superadmin) mengelompokkan booking per nomor WA: Tidak verifikasi (tidak pernah mengirim kode), Terverifikasi (belum ada booking berhasil), Pernah booking. Data demo tidak ikut di mode riil.
- Ketersediaan dihitung per **unit**, termasuk booking aktif dan blok admin. Contoh blok Voli-1 setiap Senin, Rabu, Kamis pukul 10.00–11.00 hanya memengaruhi Voli-1 pada hari yang dipilih. Menonaktifkan unit menutup booking baru dan tetap menghormati pesanan yang sudah dibuat.
- Jadwal publik hanya menampilkan waktu dan status. Detail booking diakses melalui token privat. Kode OTP, token booking, nomor pemesan, dan kunci admin tidak perlu dicantumkan dalam laporan uji.

## Peta kode dan perintah

| Lokasi | Kegunaan |
| --- | --- |
| `server/api.mjs` | Logika bersama untuk booking, jadwal, admin, webhook WhatsApp, dan pembayaran. |
| `server/local.mjs` / `server/cloudflare.mjs` | Server Node lokal dengan SQLite / entry point Worker staging. |
| `public/` | Halaman pelanggan dan admin, JavaScript, CSS, font, dan gambar yang diterbitkan. |
| `public/manifest.webmanifest`, `public/sw.js` | PWA katalog: manifest dan service worker (tanpa cache `/api/`). Popup pasang di `ui.js`: Chrome/Edge lewat `beforeinstallprompt`, iPhone/iPad lewat FAB + panduan Safari; tidak tampil di mode standalone. Saat ini dimatikan atas permintaan client lewat `INSTALL_PROMPT=false` di `ui.js`; ganti ke `true` untuk mengaktifkan lagi. Naikkan `CACHE` di `sw.js` bila strategi cache berubah. |
| `db/schema.ts`, `drizzle/` | Skema dan riwayat migrasi untuk SQLite serta D1. |
| `wrangler.jsonc` | Worker sela-main-staging, binding DB untuk sela-main-staging-db dan ASSETS untuk public/. |
| `tests/booking.test.mjs` | Pengujian API termasuk benturan slot, verifikasi, kedaluwarsa, blok mingguan, QRIS, ACC/Tolak, balasan WA, dan kunci harian. |

Gunakan Node.js 22.13 atau lebih baru. `npm run demo` menjalankan simulasi di port 4173 dengan database demo sendiri. Kunci admin demo tampil di terminal jika ADMIN_KEY belum diisi. `npm start` menjalankan mode lokal riil menggunakan konfigurasi dari .env. `npm test` menjalankan pengujian API.

Untuk perubahan staging, `npm run cf -- deploy --dry-run` memeriksa paket Worker. `npm run deploy:staging` menerbitkan Worker kemudian menerapkan migrasi D1 remote. Staging saat ini memakai Worker dan database yang sudah tercantum di wrangler.jsonc. Petunjuk operasional serta kontrak pembayaran lengkap ada di [README proyek](README.md). Kebutuhan produk ada di [PRD.md](PRD.md).
