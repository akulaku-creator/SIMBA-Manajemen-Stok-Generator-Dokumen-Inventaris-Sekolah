# SIMBA — Sistem Manajemen Barang & Inventaris Sekolah

**SIMBA** adalah aplikasi manajemen inventaris sekolah (BHP & Belanja Modal) beserta generator dokumen berantai otomatis (**NPB → SPB → SPPB → BAST**, **Buku-01**, **Buku-02**, dan **Laporan Mutasi BHP**).

Versi produksi ini dibangun menggunakan:
- **Frontend:** React 19 + Vite + Tailwind CSS
- **Backend & Runtime:** Node.js 26 + Express
- **Database Utama:** **SQLite 3** (bawaan Node.js `node:sqlite`, mode **WAL**, tanpa perlu install MySQL/PostgreSQL terpisah)
- **Container:** Docker multi-stage berbasis **Linux Alpine 3.22 (`node:26-alpine3.22`)**

Saat dijalankan pertama kali, database SQLite (`data/simba.db`) dibuat otomatis lengkap dengan:
- Data contoh kategori rekening belanja, master barang, pejabat penandatangan, serta transaksi penerimaan/penyaluran.
- Akun standar (`admin`, `operator`, dan `guru`) yang siap diaktivasi kata sandinya saat login pertama kali.
- Pengaman level database (*anti-manipulasi stok manual* & tabel audit permanen `db_audit_logs`).

---

## Pilih Cara Instalasi

| Metode | Cocok Untuk | Kelebihan |
|---|---|---|
| **Cara 1: Docker Compose** *(Disarankan)* | Windows 10/11 & Server Linux | Paling praktis, otomatis terisolasi, data SQLite aman di volume permanen |
| **Cara 2: Langsung dengan Node.js 26 di Windows** | Komputer TU/Operator Windows tanpa Docker | Ringan, cukup jalankan 3 perintah di Command Prompt / PowerShell |
| **Cara 3: Langsung dengan Node.js 26 di Linux** | Server sekolah Ubuntu / Debian | Hemat RAM, cocok dijadikan service `systemd` agar menyala otomatis |

---

## Cara 1: Instalasi dengan Docker (Windows & Linux) — *Paling Mudah*

### Langkah 1 — Install Docker
- **Di Windows:** Unduh dan install **Docker Desktop for Windows** dari [docker.com/products/docker-desktop](https://www.docker.com/products/docker-desktop/), lalu buka Docker Desktop dan tunggu sampai statusnya *Engine running* (ikon paus hijau di pojok kanan bawah).
- **Di Linux (Ubuntu/Debian):** Jalankan perintah berikut di Terminal:
  ```bash
  curl -fsSL https://get.docker.com | sh
  sudo usermod -aG docker $USER
  ```
  *(Logout lalu login ulang setelah perintah di atas).*

### Langkah 2 — Masuk ke Folder Proyek SIMBA
Buka **PowerShell / Command Prompt** (Windows) atau **Terminal** (Linux), lalu masuk ke folder proyek SIMBA:
```bash
cd path/ke/folder-simba
```

### Langkah 3 — Jalankan Aplikasi dengan Docker Compose
Cukup jalankan **satu perintah** ini:
```bash
docker compose up -d --build
```
Tunggu proses *build* selesai (±1–2 menit pada kali pertama).

### Langkah 4 — Buka Aplikasi di Browser
Buka Google Chrome / Microsoft Edge dan kunjungi:
- Dari komputer server sendiri: **`http://localhost:3000`**
- Dari komputer lain di jaringan Wi-Fi/LAN sekolah: **`http://<IP-SERVER>:3000`**

### Perintah Docker Penting Lainnya
- **Melihat status & log aplikasi:**
  ```bash
  docker compose ps
  docker compose logs -f simba
  ```
- **Menghentikan aplikasi sementara** *(data tetap aman)*:
  ```bash
  docker compose stop
  ```
- **Menjalankan kembali:**
  ```bash
  docker compose start
  ```
- **Memperbarui aplikasi setelah ada update kode:**
  ```bash
  docker compose up -d --build
  ```

> **Catatan Penyimpanan Permanen:** Database SQLite disimpan di Docker Volume bernama `simba_sqlite_data` (`/app/data/simba.db`). Data **tidak akan hilang** meskipun container di-restart atau di-update. *(Jangan jalankan `docker compose down -v` karena opsi `-v` menghapus volume data).*

---

## Cara 2: Instalasi Langsung di Windows (Tanpa Docker)

### Langkah 1 — Install Node.js 26
1. Buka [nodejs.org](https://nodejs.org/) lalu unduh installer **Node.js versi 26** (`.msi` Windows 64-bit).
2. Jalankan installer dan klik **Next** sampai selesai.
3. Buka **Command Prompt (CMD)** atau **PowerShell**, lalu pastikan Node.js 26 sudah terpasang:
   ```cmd
   node -v
   ```
   *(Pastikan muncul versi `v26.x.x`).*

### Langkah 2 — Salin Pengaturan `.env`
1. Masuk ke folder proyek SIMBA di CMD/PowerShell:
   ```cmd
   cd C:\simba
   ```
2. Salin file contoh pengaturan `.env.example` menjadi `.env`:
   ```cmd
   copy .env.example .env
   ```
   *(Anda dapat membuka `.env` dengan Notepad jika ingin mengubah `PORT=3000` atau lokasi file `SQLITE_DB_PATH=./data/simba.db`).*

### Langkah 3 — Install Paket, Build, dan Jalankan
Jalankan perintah berikut secara berurutan:
```cmd
npm install
npm run build
set NODE_ENV=production&& npm start
```
*(Jika memakai **PowerShell**, gunakan:* `$env:NODE_ENV="production"; npm start`*).*

Jika berhasil, akan muncul tulisan:
```text
SQLite ready at C:\simba\data\simba.db (initial sample data & standard users seeded)
Server running on http://0.0.0.0:3000
```
Buka browser lalu akses **`http://localhost:3000`**.

---

## Cara 3: Instalasi Langsung di Linux (Ubuntu / Debian)

### Langkah 1 — Install Node.js 26
```bash
curl -fsSL https://deb.nodesource.com/setup_26.x | sudo -E bash -
sudo apt-get install -y nodejs
node -v
```

### Langkah 2 — Siapkan Folder & Jalankan Build Produksi
```bash
cd /opt/simba
cp .env.example .env
npm install
npm run build
```

### Langkah 3 — Jalankan Aplikasi
Untuk pengujian langsung:
```bash
NODE_ENV=production npm start
```
Buka firewall port `3000` (jika UFW aktif) agar bisa diakses dari komputer lain di jaringan sekolah:
```bash
sudo ufw allow 3000/tcp
```

### (Opsional) Agar Otomatis Jalan Saat Server Linux Menyala (`systemd`)
Buat file service `/etc/systemd/system/simba.service`:
```ini
[Unit]
Description=SIMBA Inventaris Sekolah
After=network.target

[Service]
Type=simple
User=www-data
WorkingDirectory=/opt/simba
Environment=NODE_ENV=production
Environment=PORT=3000
Environment=SQLITE_DB_PATH=/opt/simba/data/simba.db
ExecStart=/usr/bin/node /opt/simba/dist-server/server.mjs
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
```
Lalu aktifkan service:
```bash
sudo mkdir -p /opt/simba/data
sudo chown -R www-data:www-data /opt/simba/data
sudo systemctl daemon-reload
sudo systemctl enable --now simba
sudo systemctl status simba
```

---

## Cara Akses dari Komputer Lain di Jaringan Sekolah (LAN)

1. Cek alamat IP komputer server:
   - **Windows:** buka CMD, ketik `ipconfig`, lihat baris **IPv4 Address** (contoh: `192.168.1.25`).
   - **Linux:** buka Terminal, ketik `hostname -I`.
2. Di komputer guru / kepala sekolah / bendahara (yang berada di Wi-Fi atau kabel LAN yang sama), buka browser dan ketik:
   ```text
   http://192.168.1.25:3000
   ```
3. *(Khusus Windows)* Jika komputer lain belum bisa membuka alamat tersebut, izinkan port `3000` di **Windows Defender Firewall** (Inbound Rules → New Rule → Port → TCP `3000` → Allow).

---

## Login Pertama Kali (Aktivasi Kata Sandi Aman)

Demi keamanan, akun standar tidak memakai password bawaan yang mudah ditebak. Saat pertama kali masuk:
1. Di halaman login SIMBA, masukkan username standar:
   - **`admin`** *(Administrator / Pengelola penuh)*
   - **`operator`** *(Pengurus Barang / Operator)*
   - **`guru`** *(Pengguna / Pemohon Unit)*
2. Kosongkan atau klik **Masuk**, sistem akan otomatis memunculkan formulir **Aktivasi Kredensial Pertama Kali**.
3. Buat kata sandi pribadi Anda (minimal **8 karakter**, kombinasi huruf dan angka). Kata sandi akan disimpan dalam bentuk hash terenkripsi di database SQLite.

---

## Backup & Restore Data SQLite

Seluruh data aplikasi SIMBA tersimpan di satu file utama: **`simba.db`**.

- **Backup jika memakai Instalasi Langsung (Windows/Linux):**
  1. Selain menggunakan menu **Pengaturan → Backup JSON** di dalam aplikasi, Anda juga dapat menyalin folder `data/` (`simba.db`, `simba.db-wal`, `simba.db-shm`) ke flashdisk atau Google Drive secara berkala (sebaiknya saat aplikasi sedang dihentikan).
- **Backup jika memakai Docker Compose:**
  ```bash
  docker cp simba-app:/app/data/simba.db ./backup-simba-$(date +%Y%m%d).db
  ```
- **Restore ke Docker Compose:**
  ```bash
  docker compose stop
  docker cp ./backup-simba.db simba-app:/app/data/simba.db
  docker compose start
  ```

---

## Pemecahan Masalah Umum (Troubleshooting)

1. **Error `port is already allocated` / Port 3000 sudah dipakai aplikasi lain**
   - Ubah `PORT=3000` di file `.env` (atau di `docker-compose.yml` bagian `ports: - "3080:3000"`) ke angka lain misalnya `3080`, lalu restart aplikasi.
2. **Database tidak bisa menulis di Linux (`SQLITE_READONLY` / `EACCES`)**
   - Pastikan folder `data/` memiliki hak akses tulis untuk user yang menjalankan Node.js (`chmod -R 775 data`).
3. **Versi Node.js terlalu lama (`node:sqlite` tidak ditemukan)**
   - Pastikan Anda memakai **Node.js 26** (atau minimal v22.13+). Cek dengan perintah `node -v`.
4. **Cek Kesehatan Server API**
   - Buka **`http://localhost:3000/api/health`** di browser. Jika normal, akan tampil:
     ```json
     {"ok":true,"db":"sqlite","status":"healthy"}
     ```
