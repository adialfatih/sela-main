# Sela Main — panduan untuk agen

Gunakan bahasa Indonesia, sapa pemilik proyek dengan “Bos”, dan gunakan nama Jarvis untuk diri sendiri. Jalankan perintah di bawah dari folder yang berisi `package.json` dan `wrangler.jsonc`.

## Posisi proyek per 8 Desember 2026

**Tugas berikutnya adalah menyambungkan pesan WhatsApp masuk untuk uji reverse OTP di staging.** Bos sudah menerbitkan [Worker staging](https://sela-main-staging.adisubuh9d.workers.dev/) dan melaporkan bahwa `GET /api/catalog` berhasil. Wrangler sudah mencatat ID database D1 di `wrangler.jsonc`. Verifikasi ini mencakup katalog. Belum ada konfirmasi uji booking dari awal sampai akhir melalui WhatsApp dan pembayaran di domain tersebut.

| Bagian | Sudah dikerjakan | Belum atau masih perlu dibuktikan |
| --- | --- | --- |
| Web pelanggan | Katalog tanpa login, galeri olahraga, jadwal per unit, pemilihan jam, harga, dan riwayat booking pada perangkat pemesan. Unit awal Voli-1, Voli-2, Padel-1, dan Badminton-1. | Uji alur lengkap dari browser HP di staging. |
| Admin | Halaman `/admin` untuk tambah/edit unit, tarif, status aktif, blok sekali pakai atau mingguan, serta konfirmasi transfer. Gambar basket, tenis meja, dan futsal siap dipakai. | Akses admin serta konfigurasi secret staging belum dikonfirmasi. Tarif, jam operasional, dan petunjuk transfer riil perlu konfirmasi Bos sebelum dipakai untuk pelanggan. |
| WhatsApp | Aplikasi membuat kode, membuka WhatsApp, memeriksa nomor pengirim dan kode melalui webhook, lalu menampilkan pembayaran setelah verifikasi. | Kontrak HMAC RJS Gateway sudah diterapkan untuk Hava. Satu pesan WA asli belum diuji. |
| Pembayaran | QRIS statis (diunggah di admin) dengan nominal harga + kode unik, tombol Saya sudah bayar, ACC/Tolak admin dengan notifikasi WA via RJS Gateway. Endpoint webhook pembayaran tetap tersedia. | QRIS riil dan RJS_API_KEY belum dipasang di staging. Uji pembayaran dan kiriman WA di staging masih tertunda. |
| Infrastruktur dan klien | Web berjalan lokal dengan SQLite dan di Cloudflare Workers dengan D1. API tersedia untuk klien lain. | Flutter merupakan rencana lanjutan. |

## Kerjakan berikutnya, sesuai urutan

1. **Gunakan agent Hava.** Konfigurasikan hanya sender `hava` sesuai bagian Kontrak gateway di README. Pengaturan SiRumah–SIGAP dan agent lainnya terpisah.
2. **Pastikan deployment penerima HMAC sudah sukses.** Worker memeriksa tanda tangan X-Sela atas body mentah, timestamp dan sender hava. Siapkan secret bersama yang baru untuk pasangan Hava–Sela Main.
3. **Siapkan staging untuk alur riil.** Pertahankan `BOOKING_DEMO=0`. Untuk pengujian dengan QRIS manual, pastikan `WA_NUMBER` (format internasional, digit saja), `WA_WEBHOOK_KEY`, `RJS_API_KEY`, dan `ADMIN_KEY` telah diisi, lalu unggah QRIS dari tab QRIS di `/admin`. `PAYMENT_INSTRUCTIONS` opsional. Gunakan `npm run cf -- secret list` untuk melihat nama yang terpasang dan `npm run cf -- secret put NAMA_VARIABEL` untuk mengisi nilai yang diperlukan. Tanpa konfigurasi yang disyaratkan server, katalog bisa berhasil sementara `POST /api/bookings` mengembalikan 503. Untuk webhook pembayaran otomatis, gunakan `PAYMENT_WEBHOOK_KEY`.
4. **Uji di HP dengan satu unit dan jam yang disepakati.** Buat booking, kirim kode dari nomor pemesan, dan pastikan halaman berpindah dari `wa` ke `payment`. Periksa bahwa nomor lain atau kode kedaluwarsa ditolak dan pengiriman ulang webhook tidak memperpanjang waktu bayar. Tekan Saya sudah bayar, lalu ACC melalui admin dan pastikan WA konfirmasi diterima. Uji juga Tolak pada booking lain. Pada perangkat kedua, jadwal harus menampilkan **Dibooking** beserta jamnya tanpa identitas pemesan. Slot tersebut harus menolak booking kedua, sedangkan unit lain tetap dapat dipesan.
5. **Catat hasil aktual.** Setelah uji staging berhasil, perbarui status dokumen ini dengan tanggal dan langkah yang sudah terbukti. Jika Bos memilih pembayaran otomatis, minta kontrak providernya sebelum mengerjakan adapter.

## Aturan yang perlu dijaga

- Jadwal memakai WIB. Jam operasional awal 07.00–22.00, interval pelanggan 30 menit, durasi maksimal 4 jam per booking. Dua interval yang bertemu tepat di jam selesai boleh berurutan. Tanggal main hanya hari ini sampai 6 hari ke depan (7 tanggal, `BOOKING_DAYS`).
- Satu nomor WhatsApp dan satu perangkat hanya boleh punya satu booking aktif (`wa`, `payment`, `review`, `booked`) per tanggal main. Booking yang kedaluwarsa atau ditolak membebaskan tanggal itu. Perangkat dikenali dari cookie `sm_device` (HttpOnly) dengan salinan di localStorage; menghapus data browser atau pindah browser bisa melewati kunci perangkat, sedangkan kunci nomor tetap berlaku.
- Status normal bergerak dari `wa` (slot ditahan 5 menit), ke `payment` (15 menit sejak verifikasi, nominal = harga + kode unik Rp1–999, QRIS tampil dan dikirim lewat WA), ke `review` setelah pelanggan menekan Saya sudah bayar (maks. 2 jam atau sampai jam main, minimal 15 menit), lalu `booked` (ACC admin) atau `rejected` (Tolak admin, slot dilepas). ACC dan Tolak mengirim WA melalui RJS Gateway. Slot kedaluwarsa kembali tersedia. Pembayaran terlambat perlu direkonsiliasi agar tidak mengambil slot pemesan berikutnya.
- Ketersediaan dihitung per **unit**, termasuk booking aktif dan blok admin. Contoh blok Voli-1 setiap Senin, Rabu, Kamis pukul 10.00–11.00 hanya memengaruhi Voli-1 pada hari yang dipilih. Menonaktifkan unit menutup booking baru dan tetap menghormati pesanan yang sudah dibuat.
- Jadwal publik hanya menampilkan waktu dan status. Detail booking diakses melalui token privat. Kode OTP, token booking, nomor pemesan, dan kunci admin tidak perlu dicantumkan dalam laporan uji.

## Peta kode dan perintah

| Lokasi | Kegunaan |
| --- | --- |
| `server/api.mjs` | Logika bersama untuk booking, jadwal, admin, webhook WhatsApp, dan pembayaran. |
| `server/local.mjs` / `server/cloudflare.mjs` | Server Node lokal dengan SQLite / entry point Worker staging. |
| `public/` | Halaman pelanggan dan admin, JavaScript, CSS, font, dan gambar yang diterbitkan. |
| `db/schema.ts`, `drizzle/` | Skema dan riwayat migrasi untuk SQLite serta D1. |
| `wrangler.jsonc` | Worker sela-main-staging, binding DB untuk sela-main-staging-db dan ASSETS untuk public/. |
| `tests/booking.test.mjs` | Pengujian API termasuk benturan slot, verifikasi, kedaluwarsa, dan blok mingguan. |

Gunakan Node.js 22.13 atau lebih baru. `npm run demo` menjalankan simulasi di port 4173 dengan database demo sendiri. Kunci admin demo tampil di terminal jika ADMIN_KEY belum diisi. `npm start` menjalankan mode lokal riil menggunakan konfigurasi dari .env. `npm test` menjalankan pengujian API.

Untuk perubahan staging, `npm run cf -- deploy --dry-run` memeriksa paket Worker. `npm run deploy:staging` menerbitkan Worker kemudian menerapkan migrasi D1 remote. Staging saat ini memakai Worker dan database yang sudah tercantum di wrangler.jsonc. Petunjuk operasional serta kontrak pembayaran lengkap ada di [README proyek](README.md).
