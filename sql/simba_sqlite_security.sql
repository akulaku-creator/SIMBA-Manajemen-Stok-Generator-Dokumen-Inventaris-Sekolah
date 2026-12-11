-- ==============================================================================
-- SKRIP BASIS DATA & KEAMANAN SIMBA (SQLITE 3.38+ / NODE.JS 26 NATIVE node:sqlite)
-- Fitur Keamanan:
--   1. Mode WAL (Write-Ahead Logging) + Foreign Key Enforcement
--   2. Tabel Guard Transaksi (_tx_guard) & Trigger Anti-Manipulasi Stok Manual
--   3. Tabel Audit Permanen (db_audit_logs) + Proteksi Append-Only
--   4. Audit Trigger Otomatis pada Seluruh Tabel Utama (INSERT / UPDATE / DELETE)
-- ==============================================================================

PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;
PRAGMA foreign_keys = ON;
PRAGMA busy_timeout = 5000;

-- 1. Tabel Guard Internal (Mengontrol izin mutasi kolom stok secara atomik)
CREATE TABLE IF NOT EXISTS _tx_guard (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    allow_stock_mutation INTEGER NOT NULL DEFAULT 0,
    tx_actor TEXT
);

INSERT OR IGNORE INTO _tx_guard (id, allow_stock_mutation, tx_actor) VALUES (1, 0, NULL);

-- 2. Tabel Pengguna Terautentikasi
CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    uid TEXT NOT NULL UNIQUE,
    email TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'user',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 3. Tabel Kategori & Kode Rekening Belanja
CREATE TABLE IF NOT EXISTS kategori_rekening (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    client_id TEXT UNIQUE,
    kode_rekening TEXT NOT NULL UNIQUE,
    nama_kategori TEXT NOT NULL,
    jenis_belanja TEXT NOT NULL DEFAULT 'BHP' CHECK (jenis_belanja IN ('BHP', 'MODAL')),
    prefix_kode TEXT,
    deskripsi TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 4. Tabel Master Barang & NUSP
CREATE TABLE IF NOT EXISTS master_barang (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    client_id TEXT UNIQUE,
    kode_barang TEXT NOT NULL,
    nusp TEXT,
    nama_barang TEXT NOT NULL,
    spesifikasi TEXT,
    satuan TEXT NOT NULL,
    harga_satuan REAL NOT NULL DEFAULT 0 CHECK (harga_satuan >= 0),
    stok_awal INTEGER NOT NULL DEFAULT 0 CHECK (stok_awal >= 0),
    stok_saat_ini INTEGER NOT NULL DEFAULT 0 CHECK (stok_saat_ini >= 0),
    lokasi_gudang TEXT,
    kategori_id INTEGER REFERENCES kategori_rekening(id) ON DELETE SET NULL,
    kode_rekening TEXT,
    nama_rekening TEXT,
    kategori_label TEXT,
    jenis_aset TEXT NOT NULL DEFAULT 'BHP' CHECK (jenis_aset IN ('BHP', 'MODAL')),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_dedup_key
    ON master_barang (nama_barang, kode_rekening, harga_satuan);

-- 5. Tabel Pejabat Penandatangan
CREATE TABLE IF NOT EXISTS pejabat_penandatangan (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    client_id TEXT UNIQUE,
    peran TEXT NOT NULL DEFAULT 'PENGURUS_BARANG',
    nama_lengkap TEXT NOT NULL,
    nip TEXT,
    pangkat_golongan TEXT,
    jabatan_label TEXT,
    unit_kerja TEXT,
    status_jabatan TEXT DEFAULT 'Definitif',
    ttd_png_path TEXT,
    stempel_png_path TEXT,
    aktif INTEGER NOT NULL DEFAULT 1,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 6. Tabel Transaksi Penerimaan & Detail
CREATE TABLE IF NOT EXISTS transaksi_penerimaan (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    client_id TEXT UNIQUE,
    no_bukti TEXT NOT NULL,
    tanggal TEXT NOT NULL,
    sumber_dana TEXT NOT NULL DEFAULT 'BOS Reguler',
    penyedia TEXT NOT NULL DEFAULT '',
    total_nilai REAL NOT NULL DEFAULT 0 CHECK (total_nilai >= 0),
    penerima_id TEXT,
    keterangan TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS detail_penerimaan (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    penerimaan_id INTEGER NOT NULL REFERENCES transaksi_penerimaan(id) ON DELETE CASCADE,
    barang_id INTEGER NOT NULL REFERENCES master_barang(id) ON DELETE RESTRICT,
    barang_client_id TEXT,
    nama_barang_snapshot TEXT,
    kode_barang_snapshot TEXT,
    nusp_snapshot TEXT,
    kode_rekening_snapshot TEXT,
    nama_rekening_snapshot TEXT,
    spesifikasi_snapshot TEXT,
    satuan_snapshot TEXT,
    jumlah INTEGER NOT NULL CHECK (jumlah >= 0),
    harga_satuan REAL NOT NULL CHECK (harga_satuan >= 0),
    subtotal REAL NOT NULL CHECK (subtotal >= 0)
);

-- 7. Tabel Transaksi Penyaluran (NPB/SPB/SPPB/BAST) & Detail
CREATE TABLE IF NOT EXISTS transaksi_penyaluran (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    client_id TEXT UNIQUE,
    nomor_urut INTEGER NOT NULL DEFAULT 1,
    no_spb TEXT NOT NULL,
    no_npb TEXT,
    no_sppb TEXT,
    no_bast TEXT,
    tanggal TEXT NOT NULL,
    unit_pemohon TEXT NOT NULL,
    keperluan_umum TEXT,
    pemohon_id TEXT,
    pemohon_nama TEXT,
    pemohon_nip TEXT,
    sarpras_id TEXT,
    pengurus_barang_id TEXT,
    kepsek_id TEXT,
    catatan TEXT,
    status TEXT NOT NULL DEFAULT 'disalurkan',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS detail_penyaluran (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    penyaluran_id INTEGER NOT NULL REFERENCES transaksi_penyaluran(id) ON DELETE CASCADE,
    barang_id INTEGER NOT NULL REFERENCES master_barang(id) ON DELETE RESTRICT,
    barang_client_id TEXT,
    item_client_id TEXT,
    nama_barang_snapshot TEXT,
    kode_barang_snapshot TEXT,
    nusp_snapshot TEXT,
    kode_rekening_snapshot TEXT,
    nama_rekening_snapshot TEXT,
    spesifikasi_snapshot TEXT,
    satuan_snapshot TEXT,
    sisa_barang_snapshot INTEGER DEFAULT 0,
    jumlah INTEGER NOT NULL CHECK (jumlah >= 0),
    harga_satuan REAL NOT NULL CHECK (harga_satuan >= 0),
    subtotal REAL NOT NULL CHECK (subtotal >= 0),
    keperluan TEXT
);

-- 8. Tabel Log Aktivitas & Pengaturan Instansi
CREATE TABLE IF NOT EXISTS log_aktivitas (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    aksi TEXT NOT NULL,
    modul TEXT NOT NULL,
    deskripsi TEXT,
    actor_email TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS pengaturan_instansi (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    config_key TEXT NOT NULL UNIQUE,
    payload TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 9. Tabel Audit Trigger Level Database (Append-Only)
CREATE TABLE IF NOT EXISTS db_audit_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    table_name TEXT NOT NULL,
    operation TEXT NOT NULL CHECK (operation IN ('INSERT', 'UPDATE', 'DELETE')),
    record_pk TEXT,
    old_data TEXT,
    new_data TEXT,
    changed_fields TEXT,
    db_user TEXT NOT NULL DEFAULT 'sqlite',
    app_actor TEXT,
    client_addr TEXT DEFAULT 'local',
    executed_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_db_audit_logs_table_time
    ON db_audit_logs (table_name, executed_at DESC);

-- ==============================================================================
-- TRIGGER 1: PROTEKSI APPEND-ONLY PADA db_audit_logs
-- ==============================================================================
CREATE TRIGGER IF NOT EXISTS trg_protect_db_audit_logs_upd
BEFORE UPDATE ON db_audit_logs
BEGIN
    SELECT RAISE(ABORT, 'AKSES DITOLAK: Catatan audit database (db_audit_logs) bersifat permanen dan tidak boleh diubah.');
END;

CREATE TRIGGER IF NOT EXISTS trg_protect_db_audit_logs_del
BEFORE DELETE ON db_audit_logs
BEGIN
    SELECT RAISE(ABORT, 'AKSES DITOLAK: Catatan audit database (db_audit_logs) bersifat permanen dan tidak boleh dihapus.');
END;

-- ==============================================================================
-- TRIGGER 2: ANTI-MANIPULASI STOK MANUAL PADA master_barang
-- ==============================================================================
CREATE TRIGGER IF NOT EXISTS trg_guard_manual_stok_insert
BEFORE INSERT ON master_barang
BEGIN
    SELECT CASE
        WHEN NEW.stok_awal < 0 OR NEW.stok_saat_ini < 0
        THEN RAISE(ABORT, 'VALIDASI GAGAL: Nilai stok barang tidak boleh negatif.')
    END;
END;

CREATE TRIGGER IF NOT EXISTS trg_guard_manual_stok_update
BEFORE UPDATE ON master_barang
BEGIN
    SELECT CASE
        WHEN NEW.stok_awal < 0 OR NEW.stok_saat_ini < 0
        THEN RAISE(ABORT, 'VALIDASI GAGAL: Nilai stok barang tidak boleh negatif.')
        WHEN (NEW.stok_saat_ini <> OLD.stok_saat_ini OR NEW.stok_awal <> OLD.stok_awal)
             AND COALESCE((SELECT allow_stock_mutation FROM _tx_guard WHERE id = 1), 0) <> 1
        THEN RAISE(ABORT, 'AKSES DITOLAK: Manipulasi stok secara manual pada master_barang dilarang. Gunakan prosedur transaksi resmi SIMBA.')
    END;
END;

-- ==============================================================================
-- TRIGGER 3: AUDIT OTOMATIS LEVEL DATABASE (INSERT / UPDATE / DELETE)
-- ==============================================================================
CREATE TRIGGER IF NOT EXISTS trg_audit_master_barang_ins
AFTER INSERT ON master_barang
BEGIN
    INSERT INTO db_audit_logs (table_name, operation, record_pk, old_data, new_data, db_user, app_actor)
    VALUES (
        'master_barang', 'INSERT', CAST(NEW.id AS TEXT), NULL,
        json_object('id', NEW.id, 'client_id', NEW.client_id, 'kode_barang', NEW.kode_barang, 'nama_barang', NEW.nama_barang, 'stok_awal', NEW.stok_awal, 'stok_saat_ini', NEW.stok_saat_ini, 'harga_satuan', NEW.harga_satuan),
        'sqlite', COALESCE((SELECT tx_actor FROM _tx_guard WHERE id = 1), 'sqlite')
    );
END;

CREATE TRIGGER IF NOT EXISTS trg_audit_master_barang_upd
AFTER UPDATE ON master_barang
BEGIN
    INSERT INTO db_audit_logs (table_name, operation, record_pk, old_data, new_data, db_user, app_actor)
    VALUES (
        'master_barang', 'UPDATE', CAST(NEW.id AS TEXT),
        json_object('id', OLD.id, 'client_id', OLD.client_id, 'nama_barang', OLD.nama_barang, 'stok_awal', OLD.stok_awal, 'stok_saat_ini', OLD.stok_saat_ini, 'harga_satuan', OLD.harga_satuan),
        json_object('id', NEW.id, 'client_id', NEW.client_id, 'nama_barang', NEW.nama_barang, 'stok_awal', NEW.stok_awal, 'stok_saat_ini', NEW.stok_saat_ini, 'harga_satuan', NEW.harga_satuan),
        'sqlite', COALESCE((SELECT tx_actor FROM _tx_guard WHERE id = 1), 'sqlite')
    );
END;

CREATE TRIGGER IF NOT EXISTS trg_audit_master_barang_del
AFTER DELETE ON master_barang
BEGIN
    INSERT INTO db_audit_logs (table_name, operation, record_pk, old_data, new_data, db_user, app_actor)
    VALUES (
        'master_barang', 'DELETE', CAST(OLD.id AS TEXT),
        json_object('id', OLD.id, 'client_id', OLD.client_id, 'kode_barang', OLD.kode_barang, 'nama_barang', OLD.nama_barang, 'stok_saat_ini', OLD.stok_saat_ini),
        NULL, 'sqlite', COALESCE((SELECT tx_actor FROM _tx_guard WHERE id = 1), 'sqlite')
    );
END;

CREATE TRIGGER IF NOT EXISTS trg_audit_transaksi_penerimaan_ins
AFTER INSERT ON transaksi_penerimaan
BEGIN
    INSERT INTO db_audit_logs (table_name, operation, record_pk, old_data, new_data, db_user, app_actor)
    VALUES (
        'transaksi_penerimaan', 'INSERT', CAST(NEW.id AS TEXT), NULL,
        json_object('id', NEW.id, 'client_id', NEW.client_id, 'no_bukti', NEW.no_bukti, 'tanggal', NEW.tanggal, 'sumber_dana', NEW.sumber_dana, 'total_nilai', NEW.total_nilai),
        'sqlite', COALESCE((SELECT tx_actor FROM _tx_guard WHERE id = 1), 'sqlite')
    );
END;

CREATE TRIGGER IF NOT EXISTS trg_audit_transaksi_penerimaan_del
AFTER DELETE ON transaksi_penerimaan
BEGIN
    INSERT INTO db_audit_logs (table_name, operation, record_pk, old_data, new_data, db_user, app_actor)
    VALUES (
        'transaksi_penerimaan', 'DELETE', CAST(OLD.id AS TEXT),
        json_object('id', OLD.id, 'client_id', OLD.client_id, 'no_bukti', OLD.no_bukti, 'total_nilai', OLD.total_nilai),
        NULL, 'sqlite', COALESCE((SELECT tx_actor FROM _tx_guard WHERE id = 1), 'sqlite')
    );
END;

CREATE TRIGGER IF NOT EXISTS trg_audit_transaksi_penyaluran_ins
AFTER INSERT ON transaksi_penyaluran
BEGIN
    INSERT INTO db_audit_logs (table_name, operation, record_pk, old_data, new_data, db_user, app_actor)
    VALUES (
        'transaksi_penyaluran', 'INSERT', CAST(NEW.id AS TEXT), NULL,
        json_object('id', NEW.id, 'client_id', NEW.client_id, 'nomor_urut', NEW.nomor_urut, 'no_spb', NEW.no_spb, 'no_bast', NEW.no_bast, 'unit_pemohon', NEW.unit_pemohon),
        'sqlite', COALESCE((SELECT tx_actor FROM _tx_guard WHERE id = 1), 'sqlite')
    );
END;

CREATE TRIGGER IF NOT EXISTS trg_audit_transaksi_penyaluran_del
AFTER DELETE ON transaksi_penyaluran
BEGIN
    INSERT INTO db_audit_logs (table_name, operation, record_pk, old_data, new_data, db_user, app_actor)
    VALUES (
        'transaksi_penyaluran', 'DELETE', CAST(OLD.id AS TEXT),
        json_object('id', OLD.id, 'client_id', OLD.client_id, 'no_spb', OLD.no_spb, 'no_bast', OLD.no_bast),
        NULL, 'sqlite', COALESCE((SELECT tx_actor FROM _tx_guard WHERE id = 1), 'sqlite')
    );
END;

CREATE TRIGGER IF NOT EXISTS trg_audit_pengaturan_instansi_ins
AFTER INSERT ON pengaturan_instansi
BEGIN
    INSERT INTO db_audit_logs (table_name, operation, record_pk, old_data, new_data, db_user, app_actor)
    VALUES (
        'pengaturan_instansi', 'INSERT', NEW.config_key, NULL,
        CASE WHEN NEW.config_key = 'app_users_secrets'
             THEN json_object('config_key', NEW.config_key, 'payload', json('{"redacted":true}'))
             ELSE json_object('config_key', NEW.config_key, 'updated_at', NEW.updated_at)
        END,
        'sqlite', COALESCE((SELECT tx_actor FROM _tx_guard WHERE id = 1), 'sqlite')
    );
END;

CREATE TRIGGER IF NOT EXISTS trg_audit_pengaturan_instansi_upd
AFTER UPDATE ON pengaturan_instansi
BEGIN
    INSERT INTO db_audit_logs (table_name, operation, record_pk, old_data, new_data, db_user, app_actor)
    VALUES (
        'pengaturan_instansi', 'UPDATE', NEW.config_key,
        CASE WHEN OLD.config_key = 'app_users_secrets'
             THEN json_object('config_key', OLD.config_key, 'payload', json('{"redacted":true}'))
             ELSE json_object('config_key', OLD.config_key, 'updated_at', OLD.updated_at)
        END,
        CASE WHEN NEW.config_key = 'app_users_secrets'
             THEN json_object('config_key', NEW.config_key, 'payload', json('{"redacted":true}'))
             ELSE json_object('config_key', NEW.config_key, 'updated_at', NEW.updated_at)
        END,
        'sqlite', COALESCE((SELECT tx_actor FROM _tx_guard WHERE id = 1), 'sqlite')
    );
END;
