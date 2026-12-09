# PRD — Sela Main

Dokumen kebutuhan produk untuk aplikasi booking lapangan Sela Main. Status implementasi dan hasil uji terbaru ada di [AGENTS.md](AGENTS.md); detail teknis dan kontrak integrasi ada di [README.md](README.md).

| | |
| --- | --- |
| Versi | 1.0 — 9 Desember 2026 |
| Status | MVP berjalan di staging ([play.rjs.web.id](https://play.rjs.web.id/)) |
| Pemilik produk | Pengelola Sela Main |

## 1. Latar belakang

Pemesanan lapangan saat ini membutuhkan komunikasi manual: pelanggan menanyakan jadwal kosong, pengelola mencatat, lalu mencocokkan transfer satu per satu. Proses ini lambat, rawan bentrok jadwal, dan sulit dipantau.

Sela Main menyediakan halaman web tempat pelanggan melihat jadwal kosong per unit lapangan, memesan, memverifikasi nomor WhatsApp, dan membayar dengan QRIS, tanpa membuat akun. Pengelola mengatur unit, tarif, slot tertutup, dan konfirmasi pembayaran dari satu halaman admin.

## 2. Tujuan

1. Pelanggan dapat memesan lapangan dari HP dalam beberapa menit tanpa login.
2. Tidak ada dua booking yang menempati unit dan jam yang sama.
3. Setiap booking terikat ke nomor WhatsApp yang terbukti dimiliki pemesan.
4. Pengelola dapat mencocokkan pembayaran QRIS dengan cepat melalui nominal unik.
5. Slot yang tidak dibayar kembali tersedia secara otomatis.

### Bukan tujuan (versi ini)

- Akun pelanggan, login, atau profil.
- Pembayaran otomatis lewat payment gateway (endpoint webhook sudah disiapkan, provider belum dipilih).
- Aplikasi mobile native (Flutter direncanakan setelah web stabil).
- Pembatalan atau reschedule oleh pelanggan, refund otomatis, membership, dan promo.

## 3. Pengguna

| Peran | Kebutuhan utama |
| --- | --- |
| **Pelanggan** | Melihat jadwal kosong, memesan cepat dari HP, tahu berapa yang harus dibayar, dan mendapat kepastian lewat WhatsApp. |
| **Pengelola (admin)** | Mengatur unit dan tarif, menutup slot untuk acara/rutinitas, memeriksa mutasi dan menyetujui atau menolak pembayaran. |
| **Klien lain** | Aplikasi lain (misalnya Flutter) memakai API yang sama. |

## 4. Alur utama

```
Pilih olahraga → Lihat jadwal / Booking
  → pilih unit, tanggal (7 hari), jam mulai, durasi
  → isi nama + nomor WhatsApp
  → kirim kode verifikasi lewat WhatsApp (5 menit)          [wa]
  → QRIS + nominal unik tampil dan dikirim via WA (15 menit) [payment]
  → pelanggan bayar, tekan "Saya sudah bayar"                [review]
  → admin cek mutasi → ACC                                   [booked]
                     → Tolak + alasan, slot dilepas          [rejected]
```

Jika batas waktu suatu tahap habis, booking menjadi **kedaluwarsa** dan slot kembali tersedia.

## 5. Kebutuhan fungsional

### 5.1 Katalog dan jadwal

- **F1.** Katalog menampilkan kategori olahraga aktif beserta unitnya, tanpa login. Setiap kartu punya tombol **Lihat jadwal** dan **Booking**.
- **F2.** Ketersediaan dihitung per unit lapangan. Booking dan blok admin di satu unit tidak memengaruhi unit lain.
- **F3.** Tanggal main hanya **hari ini sampai 6 hari ke depan** (7 tanggal, diatur `BOOKING_DAYS`). Tanggal dipilih dari deretan tombol yang bisa digeser; server menolak tanggal di luar rentang.
- **F4.** Jam operasional 07.00–22.00 WIB dengan interval 30 menit. Durasi 30 menit sampai 4 jam, dipilih dengan slider. Jam yang sudah lewat tidak bisa dipilih.
- **F5.** Jam yang sudah dibooking, sedang diproses, atau diblok admin tidak bisa dipilih dan berlabel **Booked**. Jadwal publik hanya menampilkan waktu dan status, tanpa identitas pemesan.

### 5.2 Pemesanan dan verifikasi WhatsApp

- **F6.** Pelanggan mengisi nama (2–100 karakter) dan nomor WhatsApp Indonesia. Slot ditahan 5 menit sejak booking dibuat.
- **F7.** Aplikasi menampilkan kode verifikasi dan tombol untuk membuka WhatsApp ke nomor pengelola. Pelanggan mengirim kode dari nomor yang didaftarkan.
- **F8.** Server hanya menerima webhook bertanda tangan HMAC dari agent Hava. Kode dan nomor pengirim harus cocok sebelum waktu habis.
- **F9.** Setiap percobaan verifikasi dibalas lewat WhatsApp: berhasil (diminta kembali ke aplikasi), kode tidak dikenal, nomor berbeda, sudah terverifikasi, atau waktu habis.
- **F10. Satu booking per tanggal main.** Satu nomor WhatsApp dan satu perangkat hanya boleh punya satu booking aktif (`wa`, `payment`, `review`, `booked`) untuk setiap tanggal main. Tanggal lain tetap boleh. Booking yang kedaluwarsa atau ditolak membebaskan tanggal itu.

### 5.3 Pembayaran

- **F11.** Setelah verifikasi, nominal menjadi harga + **kode unik Rp1–999** yang tidak sama dengan tagihan lain yang masih terbuka. Masa bayar 15 menit.
- **F12.** Halaman menampilkan QRIS (bisa disimpan), nominal persis dengan tombol salin, dan hitung mundur. Pesan WA berisi nominal yang sama dan gambar QRIS.
- **F13.** Tombol **Saya sudah bayar** memindahkan booking ke `review`. Slot ditahan sampai 2 jam atau sampai jam main dimulai (mana yang lebih dulu), minimal 15 menit.
- **F14.** Pembayaran yang baru diketahui setelah batas waktu tidak boleh menimpa booking pelanggan lain; pengelola merekonsiliasi secara manual.

### 5.4 Admin

- **F15.** Halaman `/admin` dibuka dari address bar dan dilindungi `ADMIN_KEY`; katalog publik tidak menautkannya.
- **F16.** Tambah/edit unit: nama, olahraga, tarif per jam, status aktif. Unit nonaktif menutup booking baru, booking lama tetap berjalan dengan harga tersimpan.
- **F17.** Blok slot sekali pakai atau mingguan per unit (misalnya Voli-1 setiap Senin, Rabu, Kamis 10.00–11.00). Blok ditolak jika berbenturan dengan booking aktif atau blok lain.
- **F18.** Tab **Pembayaran** menampilkan booking `review` lebih dulu, lalu `payment`, dengan nama, nomor, nominal, dan kode unik yang disorot.
- **F19.** **ACC** (catatan mutasi opsional) menjadikan booking `booked`. **Tolak** wajib beralasan, menjadikan `rejected`, dan melepas slot. Keduanya mengirim WhatsApp ke pelanggan; hasil pengiriman ditampilkan ke admin.
- **F20.** Tab **QRIS** untuk mengunggah gambar QRIS (PNG/JPG/WebP, maks. 700 KB).

### 5.5 Riwayat pelanggan

- **F21.** Booking tersimpan di perangkat pemesan melalui token privat. **Booking saya** menampilkan status terbaru dan diperbarui otomatis.

## 6. Kebutuhan non-fungsional

| Area | Kebutuhan |
| --- | --- |
| Konsistensi | Pengecekan bentrok slot, blok admin, dan kunci harian dilakukan dalam satu perintah tulis ke database, sehingga permintaan bersamaan tidak menghasilkan booking ganda. |
| Privasi | Jadwal publik tanpa identitas. Detail booking hanya lewat token privat. Log tidak memuat nomor lengkap atau kode verifikasi. |
| Keamanan | Webhook WhatsApp diverifikasi HMAC-SHA256 dengan toleransi waktu 5 menit. Endpoint admin dan webhook pembayaran memakai kunci terpisah. |
| Ketahanan | Kegagalan kirim WhatsApp tidak membatalkan transaksi; alasan kegagalan dicatat dan ditampilkan ke admin. |
| Zona waktu | Seluruh jadwal memakai WIB. |
| Perangkat | Dirancang untuk HP terlebih dulu. Aset diberi versi (`?v=`) agar perubahan langsung terlihat. |
| Infrastruktur | Cloudflare Workers + D1 untuk staging/produksi, Node + SQLite untuk lokal dan tes. Deploy otomatis dari `main` setelah tes lolos. |

## 7. Integrasi

| Sistem | Kegunaan |
| --- | --- |
| RJS Gateway (agent Hava) — masuk | Meneruskan pesan WhatsApp berisi kode verifikasi ke `/api/webhooks/whatsapp`. |
| RJS Gateway — keluar | `POST /api/send/number` untuk balasan verifikasi, QRIS, ACC, dan Tolak. |
| Payment webhook (opsional) | `POST /api/webhooks/payment` untuk adapter penyedia pembayaran di masa depan. |

## 8. Metrik keberhasilan

- Persentase booking yang sampai `booked` dari seluruh booking yang dibuat.
- Waktu rata-rata dari booking dibuat sampai `booked`.
- Jumlah booking ganda pada unit dan jam yang sama: **harus 0**.
- Persentase pesan WhatsApp keluar yang berhasil terkirim.
- Waktu rata-rata admin memproses booking `review`.

## 9. Risiko dan batasan

- **Kunci perangkat bisa dilewati** dengan menghapus data browser, mode incognito, atau pindah browser. Kunci nomor WhatsApp tetap berlaku karena nomornya terverifikasi.
- **Konfirmasi manual** bergantung pada kecepatan admin; booking `review` yang tidak diproses akan kedaluwarsa.
- **Ketergantungan gateway WhatsApp**: jika gateway bermasalah, verifikasi dan notifikasi terhambat.
- Satu nomor hanya bisa memesan satu unit per tanggal; rombongan yang butuh dua lapangan sekaligus belum didukung.

## 10. Keputusan yang masih terbuka

- Tarif final per unit dan jam operasional riil.
- QRIS final dan teks `PAYMENT_INSTRUCTIONS`.
- Kebijakan pembatalan, reschedule, dan pengembalian dana.
- Pilihan penyedia pembayaran otomatis, jika diperlukan.

## 11. Rencana lanjutan

1. Selesaikan uji staging (uji negatif WhatsApp, Tolak, kunci harian dari dua perangkat).
2. Konfigurasi data riil dan buka untuk pelanggan.
3. Laporan sederhana untuk admin (pendapatan dan okupansi per unit).
4. Aplikasi Flutter memakai API yang sama.
5. Pembayaran otomatis bila penyedia sudah dipilih.
