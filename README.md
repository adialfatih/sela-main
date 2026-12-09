# Sela Main

Aplikasi web booking lapangan tanpa akun pelanggan. Jalankan dari folder ini dengan Node.js 22.13 atau lebih baru. Aplikasi memakai modul bawaan Node dan SQLite, tanpa pemasangan paket.

## Coba aplikasi

Jalankan `npm run demo`, lalu buka http://127.0.0.1:4173. Mode ini menyediakan tombol simulasi WhatsApp dan pembayaran. Kunci admin demo dibuat di terminal setiap kali server dijalankan, kecuali ADMIN_KEY sudah diisi. Buka `/admin` untuk menambah unit atau mengaktifkan cabang olahraga cadangan. Riwayat pribadi disimpan melalui token acak pada perangkat pemesan. Database demo berada di data/demo.sqlite.

## Area pengelola

Buka `/admin` langsung dari address bar; katalog publik tidak menautkan halaman ini. Masukkan ADMIN_KEY atau kunci demo dari terminal.

- **Lapangan** menampilkan semua unit. Tambah lapangan atau pilih **Edit** untuk mengubah nama, olahraga, tarif, dan status. Unit nonaktif ditutup untuk pesanan baru. Booking yang sudah dibuat tetap bisa dilanjutkan dengan harga yang tersimpan.
- **Slot terpakai** menerima satu tanggal atau pengulangan mingguan untuk satu unit. Misalnya pilih **Voli-1**, **Mingguan**, pukul **10.00–11.00 WIB**, lalu centang **Senin**, **Rabu**, dan **Kamis**. Isi tanggal mulai dan, jika perlu, tanggal akhir inklusif. Pengulangan tanpa tanggal akhir berjalan hingga dihapus. Jam selesai 00.00 berarti tengah malam di akhir hari pilihan.
- Slot admin tampil sebagai **Terpakai** pada jadwal publik. Sistem menolak seluruh aturan jika salah satu kejadiannya berbenturan dengan booking terkonfirmasi, slot yang masih ditahan, atau blok admin lain. **Hapus** pada jadwal mingguan menghapus seluruh pengulangan aturan tersebut.
- **Pembayaran** menampilkan transfer yang menunggu konfirmasi.

## Jalankan dengan transaksi riil

Salin .env.example menjadi .env. Isi WA_NUMBER dengan nomor tujuan internasional tanpa tanda plus, WA_WEBHOOK_KEY untuk webhook pesan masuk, RJS_API_KEY untuk mengirim pesan keluar melalui RJS Gateway, dan ADMIN_KEY untuk pengelola. Unggah gambar QRIS dari tab **QRIS** di `/admin`; PAYMENT_INSTRUCTIONS bersifat opsional sebagai catatan tambahan di bawah QRIS. Booking baru baru dibuka bila QRIS atau PAYMENT_INSTRUCTIONS tersedia. Isi PAYMENT_WEBHOOK_KEY jika menggunakan notifikasi pembayaran otomatis. Gunakan kunci acak berbeda untuk setiap layanan. Jalankan `npm start`. Database transaksi berada di data/bookings.sqlite. Hubungkan reverse proxy HTTPS ke port aplikasi agar pelanggan dan gateway dapat mengaksesnya. Variabel DB_PATH dan PORT dapat mengubah lokasi penyimpanan serta port.

Tarif awal per jam adalah Rp75.000 untuk voli, Rp160.000 untuk padel dan Rp50.000 untuk badminton. Jam buka awal 07.00–22.00 WIB, interval 30 menit, batas empat jam. Konfirmasi nilai ini dengan pengelola sebelum menerima booking riil. Tarif unit baru diatur melalui formulir pengelola. Gambar kategori merupakan ilustrasi.

## Kontrak gateway

Untuk pesan masuk, gunakan kartu agent dengan sender `hava` di RJS Gateway. Isi URL HTTPS Worker diikuti `/api/webhooks/whatsapp`, prefix `X-Sela`, dan filter `^SM[VA]-[A-F0-9]{12}$` (`SMV-` kode booking, `SMA-` kode login admin). Nonaktifkan penerusan LID saja. Gunakan secret baru khusus Hava dan isi nilai yang sama pada Worker sebagai WA_WEBHOOK_KEY. WA_NUMBER adalah nomor WhatsApp yang terhubung ke Hava, format internasional tanpa plus.

Gateway mengirim JSON dengan sender, from dan text. `from` boleh berupa 08…, 62…, +62…, atau JID seperti `62…@s.whatsapp.net`; kode tidak peka huruf besar/kecil. Setiap pesan dari gateway yang tanda tangannya valid dibalas lewat WA: berhasil (diminta kembali ke aplikasi, sekaligus QRIS dan nominal), kode tidak dikenal, nomor berbeda dengan nomor booking, sudah terverifikasi, atau waktu verifikasi habis. Permintaan dengan tanda tangan tidak valid tidak dibalas dan alasannya dicatat di log Worker (`npm run cf -- tail`). Worker memeriksa X-Sela-Timestamp (Unix detik, toleransi 5 menit) dan X-Sela-Signature (`sha256=<hex HMAC-SHA256(secret, timestamp + "." + rawBody)>`) sebelum membaca JSON. Kode dan nomor pemesan harus cocok sebelum waktu verifikasi berakhir. Setelah itu server menambahkan kode unik Rp1–999 ke harga (tidak bentrok dengan tagihan lain yang masih terbuka), status menjadi payment, dan masa bayar 15 menit dimulai. Pengiriman ulang tidak memperpanjang masa bayar maupun mengubah kode unik.

### Pesan keluar dan alur QRIS

Worker mengirim WhatsApp melalui `POST https://rjsgateway.pstx.my.id/api/send/number` dengan header `x-api-key: <RJS_API_KEY>` dan body `{"sender":"hava","nomor":"62…","teks":"…","mediaUrl":"…"}`. Respons dianggap berhasil bila `success` bernilai `true`. RJS_SENDER (bawaan `hava`) dan RJS_SEND_URL dapat mengganti sender serta alamat. Kegagalan kirim tidak membatalkan transaksi; panel admin menampilkan alasannya.

1. Setelah OTP terverifikasi, pelanggan melihat QRIS dan nominal persis (harga + kode unik) di halaman, dan menerima pesan WA yang sama dengan gambar QRIS sebagai `mediaUrl` (`/api/qris`).
2. Pelanggan menekan **Saya sudah bayar** (`POST /api/booking/paid` dengan token booking). Status menjadi `review` dan slot ditahan sampai 2 jam atau sampai jam main dimulai, mana yang lebih dulu, minimal 15 menit.
3. Admin mencocokkan mutasi di tab **Pembayaran**. **ACC** mengubah status menjadi `booked`; catatan mutasi opsional. **Tolak** memerlukan alasan, mengubah status menjadi `rejected`, dan melepas slot. Keduanya mengirim WA ke pelanggan.

Admin juga dapat mengonfirmasi booking yang belum menekan Saya sudah bayar selama masa bayarnya masih berjalan. Alternatifnya, adapter penyedia pembayaran memverifikasi notifikasi sesuai kontrak penyedia dan mengirim `POST /api/webhooks/payment` dengan header `Authorization: Bearer <PAYMENT_WEBHOOK_KEY>` serta data `{"id":"<kode booking>","status":"paid","amount":75000,"reference":"<ID transaksi unik>"}`. Jumlah menggunakan rupiah. Respons 200 berarti diproses atau sudah diterima. Verifikasi jumlah dan referensi dilakukan di server. Integrasi ini belum membuat invoice di penyedia tertentu.

Waktu habis melepaskan slot. Untuk pembayaran yang baru diketahui setelah batas waktu, server memberikan 409 agar pengelola merekonsiliasi transfer dan menangani pengembalian dana. Tidak ada konfirmasi otomatis yang menimpa booking berikutnya.

## API untuk klien lain

- GET /api/catalog memberikan kategori, unit, tarif, interval, jam buka, serta `today` dan `lastDay` (rentang tanggal yang bisa dipesan).
- GET /api/schedule?court=voli-1&day=YYYY-MM-DD memberikan rentang yang terisi beserta status tanpa identitas pemesan.
- POST /api/bookings menerima court, day, start, end, name, phone. Waktu berupa menit sejak tengah malam WIB. Respons 201 memuat token akses privat. Opsional `device` (ID perangkat dari respons sebelumnya). Respons 409 berarti interval berbenturan atau nomor/perangkat sudah punya booking aktif di tanggal itu.
- GET /api/booking memakai Authorization Bearer dengan token privat pemesan untuk membaca status terbaru.

## Verifikasi dan build

Jalankan `npm test` untuk pengujian API dan `npm run build` untuk menghasilkan Worker ES module dan migrasi D1 di dist. Pada Sites, gunakan binding D1 bernama DB dan konfigurasi runtime dari bagian transaksi riil. Set BOOKING_DEMO=1 hanya untuk pratinjau simulasi. BOOKING_DAYS (bawaan 7) mengatur jumlah tanggal yang bisa dipesan mulai hari ini. Setiap nomor WhatsApp dan perangkat (cookie `sm_device`) hanya boleh punya satu booking aktif per tanggal main; `POST /api/bookings` mengembalikan 409 bila batas ini terlampaui. Jadwal demo terpisah dari jadwal riil. Untuk webhook pada hosting privat, akses layanan hosting juga diperlukan. Situs lokal dapat dijalankan langsung tanpa build.

## Cloudflare Workers untuk uji HTTPS

Dari folder `sela-main`, jalankan `npm run cf -- login`, lalu `npm run deploy:staging`. Wrangler menerbitkan Worker **sela-main-staging**, menghubungkan database D1 **sela-main-staging-db** melalui binding **DB**, lalu menerapkan migrasi dari folder drizzle. Pada deploy pertama, izinkan Wrangler membuat D1 dan simpan ID yang ditulis ke wrangler.jsonc. Jika akun belum mempunyai subdomain workers.dev, selesaikan pemilihannya saat diminta oleh Cloudflare. Gunakan URL HTTPS yang dicetak Wrangler setelah kedua perintah berhasil. Deploy ulang memakai perintah yang sama.

Buka `/api/catalog` pada URL tersebut untuk memeriksa katalog dari D1. Atur akses pengelola lewat `npm run cf -- secret put ADMIN_KEY`, lalu masuk ke `/admin`. Aset publik dilayani dari public/. Data SQLite lokal dan file .env tidak ikut terunggah.

Mode staging memakai BOOKING_DEMO=0. Sebelum gateway terpasang, pengunjung dapat menjelajahi katalog dan jadwal. Saat siap untuk uji riil, isi WA_NUMBER, WA_WEBHOOK_KEY, dan PAYMENT_INSTRUCTIONS melalui `npm run cf -- secret put NAMA_VARIABEL`. Untuk pembayaran manual, ADMIN_KEY juga diperlukan. URL webhook WhatsApp adalah URL HTTPS Worker diikuti `/api/webhooks/whatsapp`. Format pesan dan autentikasinya ada di bagian Kontrak gateway.

### Deploy otomatis dari GitHub

Workflow `.github/workflows/deploy-staging.yml` berjalan pada push ke `main`. GitHub Actions menguji API, menerapkan migrasi D1 ke database staging yang sudah ada, lalu menerbitkan Worker di domain yang sama. Migrasi baru perlu kompatibel dengan versi Worker yang masih melayani trafik selama deployment.

Pada repo GitHub, buka **Settings → Secrets and variables → Actions** dan tambahkan repository secrets `CLOUDFLARE_ACCOUNT_ID` dan `CLOUDFLARE_API_TOKEN`. Gunakan token untuk akun staging dengan izin **Workers Scripts: Edit** dan **D1: Edit**. Secret aplikasi seperti WA_WEBHOOK_KEY tetap dikelola di Worker. Hasil setiap deployment dapat dilihat di tab **Actions**. Untuk mengulang deployment setelah secret disiapkan, pilih workflow **Deploy Sela Main to Cloudflare** dan jalankan **Run workflow** pada main.
