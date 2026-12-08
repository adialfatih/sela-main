# Sela Main — panduan untuk agen

Gunakan bahasa Indonesia, sapa pemilik proyek dengan “Bos”, dan gunakan nama Jarvis untuk diri sendiri. Jalankan perintah di bawah dari folder yang berisi `package.json` dan `wrangler.jsonc`.

## Posisi proyek per 8 Desember 2026

**Tugas berikutnya adalah menyambungkan pesan WhatsApp masuk untuk uji reverse OTP di staging.** Bos sudah menerbitkan [Worker staging](https://sela-main-staging.adisubuh9d.workers.dev/) dan melaporkan bahwa `GET /api/catalog` berhasil. Wrangler sudah mencatat ID database D1 di `wrangler.jsonc`. Verifikasi ini mencakup katalog. Belum ada konfirmasi uji booking dari awal sampai akhir melalui WhatsApp dan pembayaran di domain tersebut.

| Bagian | Sudah dikerjakan | Belum atau masih perlu dibuktikan |
| --- | --- | --- |
| Web pelanggan | Katalog tanpa login, galeri olahraga, jadwal per unit, pemilihan jam, harga, dan riwayat booking pada perangkat pemesan. Unit awal Voli-1, Voli-2, Padel-1, dan Badminton-1. | Uji alur lengkap dari browser HP di staging. |
| Admin | Halaman `/admin` untuk tambah/edit unit, tarif, status aktif, blok sekali pakai atau mingguan, serta konfirmasi transfer. Gambar basket, tenis meja, dan futsal siap dipakai. | Akses admin serta konfigurasi secret staging belum dikonfirmasi. Tarif, jam operasional, dan petunjuk transfer riil perlu konfirmasi Bos sebelum dipakai untuk pelanggan. |
| WhatsApp | Aplikasi membuat kode, membuka WhatsApp, memeriksa nomor pengirim dan kode melalui webhook, lalu menampilkan pembayaran setelah verifikasi. | Format payload dan autentikasi gateway Bos belum diterima. Satu pesan WA asli belum diuji. |
| Pembayaran | Transfer manual melalui pemeriksaan mutasi oleh admin dan endpoint webhook pembayaran yang memeriksa nominal serta referensi transaksi. | Belum ada integrasi pembuatan invoice atau notifikasi dari penyedia pembayaran tertentu. Uji transfer di staging masih tertunda. |
| Infrastruktur dan klien | Web berjalan lokal dengan SQLite dan di Cloudflare Workers dengan D1. API tersedia untuk klien lain. | Flutter merupakan rencana lanjutan. |

## Kerjakan berikutnya, sesuai urutan

1. **Dapatkan kontrak gateway dari Bos.** Minta contoh JSON untuk pesan teks masuk, lokasi nomor pengirim asli, isi pesan, serta mekanisme autentikasi atau tanda tangan. Contoh boleh disamarkan. Simpan nilai secret melalui Wrangler, bukan di percakapan atau repositori.
2. **Cocokkan dengan handler yang ada.** Endpoint staging adalah `POST https://sela-main-staging.adisubuh9d.workers.dev/api/webhooks/whatsapp`. Saat ini handler menerima JSON `{"from":"6281234567890","text":"<kode dari halaman booking>"}` dan header `Authorization: Bearer <WA_WEBHOOK_KEY>`. Jika format sudah cocok, konfigurasikan gateway langsung. Jika berbeda, sesuaikan pemetaan dan verifikasi autentikasi sesuai spesifikasi provider. Pertahankan pencocokan nomor, kode, masa berlaku, dan penanganan webhook yang dikirim ulang.
3. **Siapkan staging untuk alur riil.** Pertahankan `BOOKING_DEMO=0`. Untuk pengujian dengan transfer manual, pastikan `WA_NUMBER` (format internasional, digit saja), `WA_WEBHOOK_KEY`, `PAYMENT_INSTRUCTIONS`, dan `ADMIN_KEY` telah diisi. Gunakan `npm run cf -- secret list` untuk melihat nama yang terpasang dan `npm run cf -- secret put NAMA_VARIABEL` untuk mengisi nilai yang diperlukan. Tanpa konfigurasi yang disyaratkan server, katalog bisa berhasil sementara `POST /api/bookings` mengembalikan 503. Untuk webhook pembayaran otomatis, gunakan `PAYMENT_WEBHOOK_KEY`.
4. **Uji di HP dengan satu unit dan jam yang disepakati.** Buat booking, kirim kode dari nomor pemesan, dan pastikan halaman berpindah dari `wa` ke `payment`. Periksa bahwa nomor lain atau kode kedaluwarsa ditolak dan pengiriman ulang webhook tidak memperpanjang waktu bayar. Setelah dana diverifikasi, konfirmasikan melalui admin. Pada perangkat kedua, jadwal harus menampilkan **Dibooking** beserta jamnya tanpa identitas pemesan. Slot tersebut harus menolak booking kedua, sedangkan unit lain tetap dapat dipesan.
5. **Catat hasil aktual.** Setelah uji staging berhasil, perbarui status dokumen ini dengan tanggal dan langkah yang sudah terbukti. Jika Bos memilih pembayaran otomatis, minta kontrak providernya sebelum mengerjakan adapter.

## Aturan yang perlu dijaga

- Jadwal memakai WIB. Jam operasional awal 07.00–22.00, interval pelanggan 30 menit, durasi maksimal 4 jam per booking. Dua interval yang bertemu tepat di jam selesai boleh berurutan.
- Status normal bergerak dari `wa` (slot ditahan 5 menit), ke `payment` (10 menit sejak verifikasi), lalu `booked` setelah pembayaran terverifikasi. Slot kedaluwarsa kembali tersedia. Pembayaran terlambat perlu direkonsiliasi agar tidak mengambil slot pemesan berikutnya.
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
