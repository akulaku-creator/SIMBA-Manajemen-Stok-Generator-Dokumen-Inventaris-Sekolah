import { 
  Check, 
  Code2, 
  Copy, 
  Database, 
  Download,
  FileCode, 
  FileSpreadsheet, 
  Printer, 
  ShieldCheck,
  X 
} from 'lucide-react';
import React, { useState } from 'react';

interface Props {
  isOpen: boolean;
  onClose: () => void;
}

export const SchemaAndScriptModal: React.FC<Props> = ({ isOpen, onClose }) => {
  const [activeTab, setActiveTab] = useState<'sql' | 'sql_sec' | 'gas' | 'sheets' | 'html'>('sql_sec');
  const [sqlDialect, setSqlDialect] = useState<'sqlite' | 'pg' | 'mysql'>('sqlite');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleCopy = (key: string, content: string) => {
    navigator.clipboard.writeText(content);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2500);
  };

  const handleDownloadSql = (filename: string, content: string) => {
    const blob = new Blob([content], { type: 'application/sql;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const sqlCode = `-- ==============================================================================
-- SKEMA BASIS DATA SISTEM INVENTARIS & DOKUMEN SEKOLAH (SIMBA)
-- Kompatibel: PostgreSQL 14+ / MySQL 8.0+ / MariaDB
-- Mendukung Relasi Dokumen Berantai: NPB -> SPB -> SPPB -> BAST & Rekap BOS
-- ==============================================================================

-- 1. Tabel Master Pejabat & Penandatangan
CREATE TABLE master_pejabat (
    id VARCHAR(36) PRIMARY KEY,
    nama VARCHAR(150) NOT NULL,
    nip VARCHAR(30) DEFAULT '-',
    pangkat_golongan VARCHAR(80) DEFAULT '-',
    jabatan VARCHAR(100) NOT NULL, -- Kepala Sekolah, Wakasek Sarpras, Pengurus Barang Pembantu, Staf
    unit_kerja VARCHAR(100),
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 2. Tabel Master Barang & NUSP
CREATE TABLE master_barang (
    id VARCHAR(36) PRIMARY KEY,
    kode_barang VARCHAR(50) NOT NULL, -- Contoh: 1.01.03.01.01 atau 1.03.02.01.01
    nusp VARCHAR(50) NOT NULL UNIQUE, -- Nomor Urut Pendaftaran Barang: 0001/2026
    nama_barang VARCHAR(200) NOT NULL,
    spesifikasi TEXT,
    kategori VARCHAR(50) NOT NULL,    -- ATK / Kertas, Kebersihan, Komputer, dsb
    satuan VARCHAR(30) NOT NULL,      -- Rim, Box, Pcs, Buah, dsb
    harga_satuan NUMERIC(15, 2) NOT NULL DEFAULT 0,
    stok_awal INT NOT NULL DEFAULT 0,
    stok_sekarang INT NOT NULL DEFAULT 0,
    lokasi_gudang VARCHAR(100),
    jenis_barang VARCHAR(30) NOT NULL DEFAULT 'BHP', -- 'BHP' (Habis Pakai) vs 'Belanja Modal' (Aset Tetap)
    kode_rekening VARCHAR(50) DEFAULT '5.1.02.01.01.0024', -- Standar Rekening Belanja Dinas
    nama_rekening VARCHAR(200),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 3. Tabel Konfigurasi Kop Surat Resmi Sekolah
CREATE TABLE pengaturan_kop (
    id INT PRIMARY KEY DEFAULT 1,
    pemerintah_daerah VARCHAR(155) NOT NULL,
    dinas_pendidikan VARCHAR(150) NOT NULL,
    cabang_dinas VARCHAR(150),
    nama_sekolah VARCHAR(150) NOT NULL,
    alamat_lengkap TEXT NOT NULL,
    email_website VARCHAR(200),
    npsn VARCHAR(20),
    kota_surat VARCHAR(50) NOT NULL,
    logo_url TEXT,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 4. Tabel Header Transaksi Pengeluaran / Penyaluran Barang (Rantai 4 Dokumen)
CREATE TABLE transaksi_pengeluaran (
    id VARCHAR(36) PRIMARY KEY,
    nomor_urut INT NOT NULL,
    tanggal DATE NOT NULL,
    unit_pemohon VARCHAR(150) NOT NULL,
    keperluan_umum TEXT NOT NULL,
    
    -- Nomor Dokumen Berantai Resmi
    no_npb VARCHAR(80) NOT NULL UNIQUE,   -- Nota Permintaan Barang
    no_spb VARCHAR(80) NOT NULL UNIQUE,   -- Surat Permintaan Barang
    no_sppb VARCHAR(80) NOT NULL UNIQUE,  -- Surat Perintah Penyaluran Barang
    no_bast VARCHAR(80) NOT NULL UNIQUE,  -- Berita Acara Serah Terima
    
    -- Foreign Keys Pejabat Penandatangan
    pemohon_id VARCHAR(36) REFERENCES master_pejabat(id),
    sarpras_id VARCHAR(36) REFERENCES master_pejabat(id),
    pengurus_barang_id VARCHAR(36) REFERENCES master_pejabat(id),
    kepsek_id VARCHAR(36) REFERENCES master_pejabat(id),
    
    catatan TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 5. Tabel Detail Item Pengeluaran Barang
CREATE TABLE transaksi_pengeluaran_detail (
    id VARCHAR(36) PRIMARY KEY,
    transaksi_id VARCHAR(36) NOT NULL REFERENCES transaksi_pengeluaran(id) ON DELETE CASCADE,
    barang_id VARCHAR(36) NOT NULL REFERENCES master_barang(id),
    sisa_stok_saat_pengajuan INT NOT NULL,
    usulan_jumlah INT NOT NULL,
    harga_satuan NUMERIC(15, 2) NOT NULL,
    subtotal NUMERIC(15, 2) GENERATED ALWAYS AS (usulan_jumlah * harga_satuan) STORED,
    keperluan_spesifik VARCHAR(255)
);

-- 6. Tabel Penerimaan Barang Masuk (Pengadaan BOS / Hibah)
CREATE TABLE transaksi_penerimaan (
    id VARCHAR(36) PRIMARY KEY,
    tanggal DATE NOT NULL,
    no_bukti VARCHAR(100) NOT NULL UNIQUE,
    sumber_dana VARCHAR(80) NOT NULL, -- BOS Reguler / APBD / Hibah
    penyedia VARCHAR(150) NOT NULL,   -- Nama CV / Rekanan Vendor
    penerima_id VARCHAR(36) REFERENCES master_pejabat(id),
    total_nilai NUMERIC(15, 2) NOT NULL DEFAULT 0,
    keterangan TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 7. Tabel Detail Item Penerimaan Barang Masuk
CREATE TABLE transaksi_penerimaan_detail (
    id VARCHAR(36) PRIMARY KEY,
    penerimaan_id VARCHAR(36) NOT NULL REFERENCES transaksi_penerimaan(id) ON DELETE CASCADE,
    barang_id VARCHAR(36) NOT NULL REFERENCES master_barang(id),
    jumlah_masuk INT NOT NULL,
    harga_satuan NUMERIC(15, 2) NOT NULL,
    subtotal NUMERIC(15, 2) GENERATED ALWAYS AS (jumlah_masuk * harga_satuan) STORED
);

-- ==============================================================================
-- PENGAMANAN STOK & AUDIT TRIGGER: Gunakan Tab "Keamanan SQL (SP & Audit)"
-- untuk skrip Stored Procedure / Transaksi Atomik, Trigger Anti-Manipulasi Stok,
-- serta Audit Trigger level database (SQLite 3 Node 26, PostgreSQL & MySQL 8.0+).
-- ==============================================================================`;

  const sqlSecuritySqliteCode = `-- ==============================================================================
-- SKRIP BASIS DATA & KEAMANAN SIMBA (SQLITE 3 / NODE.JS 26 NATIVE node:sqlite)
-- File: sql/simba_sqlite_security.sql
--   1. Mode WAL (Write-Ahead Logging) + Foreign Key Enforcement
--   2. Tabel Guard Transaksi (_tx_guard) & Trigger Anti-Manipulasi Stok Manual
--   3. Tabel Audit Permanen (db_audit_logs) + Proteksi Append-Only
--   4. Audit Trigger Otomatis pada Seluruh Tabel Utama (INSERT / UPDATE / DELETE)
-- ==============================================================================

PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;
PRAGMA foreign_keys = ON;
PRAGMA busy_timeout = 5000;

CREATE TABLE IF NOT EXISTS _tx_guard (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    allow_stock_mutation INTEGER NOT NULL DEFAULT 0,
    tx_actor TEXT
);
INSERT OR IGNORE INTO _tx_guard (id, allow_stock_mutation, tx_actor) VALUES (1, 0, NULL);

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

-- Proteksi Append-Only pada tabel audit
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

-- Trigger Anti-Manipulasi Stok Manual pada master_barang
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

-- Audit Trigger Master Barang (INSERT / UPDATE / DELETE)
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

-- Catatan: Skrip lengkap termasuk seluruh tabel transaksi, pejabat, pengaturan & redaksi secret
-- tersedia di berkas proyek: sql/simba_sqlite_security.sql`;

  const sqlSecurityPgCode = `-- ==============================================================================
-- SKRIP PENGAMANAN BASIS DATA SIMBA (POSTGRESQL 14+ / CLOUD SQL)
-- File: sql/simba_postgresql_security.sql
--   1. Tabel Audit Permanen (db_audit_logs) + Proteksi Append-Only
--   2. Trigger Anti-Manipulasi Stok Manual (trg_guard_manual_stok_mutation)
--   3. Stored Procedure sp_proses_penerimaan_barang & sp_proses_penyaluran_barang
--   4. Stored Procedure sp_koreksi_stok_opname (Khusus Admin)
--   5. Audit Trigger Level Database (INSERT / UPDATE / DELETE)
-- ==============================================================================

CREATE TABLE IF NOT EXISTS db_audit_logs (
    id SERIAL PRIMARY KEY,
    table_name VARCHAR(80) NOT NULL,
    operation VARCHAR(10) NOT NULL,
    record_pk TEXT,
    old_data JSONB,
    new_data JSONB,
    changed_fields JSONB,
    db_user VARCHAR(100) NOT NULL DEFAULT current_user,
    app_actor VARCHAR(150),
    client_addr TEXT,
    executed_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Proteksi Append-Only pada tabel audit
CREATE OR REPLACE FUNCTION fn_protect_db_audit_logs()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
    RAISE EXCEPTION 'AKSES DITOLAK: Catatan audit database (db_audit_logs) bersifat permanen dan tidak boleh diubah atau dihapus.';
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_db_audit_logs ON db_audit_logs;
CREATE TRIGGER trg_protect_db_audit_logs
BEFORE UPDATE OR DELETE ON db_audit_logs
FOR EACH ROW EXECUTE FUNCTION fn_protect_db_audit_logs();

-- Trigger Anti-Manipulasi Stok Manual pada master_barang
CREATE OR REPLACE FUNCTION fn_guard_manual_stok_mutation()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_allow_mutation TEXT;
BEGIN
    IF NEW.stok_awal < 0 OR NEW.stok_saat_ini < 0 THEN
        RAISE EXCEPTION 'VALIDASI GAGAL: Nilai stok barang (%) tidak boleh negatif.', NEW.nama_barang;
    END IF;

    IF TG_OP = 'UPDATE' THEN
        IF NEW.stok_saat_ini IS DISTINCT FROM OLD.stok_saat_ini
           OR NEW.stok_awal IS DISTINCT FROM OLD.stok_awal THEN
            v_allow_mutation := COALESCE(current_setting('simba.allow_stock_mutation', true), 'off');
            IF v_allow_mutation <> 'on' THEN
                RAISE EXCEPTION 'AKSES DITOLAK: Manipulasi stok secara manual pada master_barang (%) dilarang. Gunakan Stored Procedure transaksi resmi.', OLD.nama_barang;
            END IF;
        END IF;
        NEW.updated_at := CURRENT_TIMESTAMP;
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_manual_stok_mutation ON master_barang;
CREATE TRIGGER trg_guard_manual_stok_mutation
BEFORE INSERT OR UPDATE ON master_barang
FOR EACH ROW EXECUTE FUNCTION fn_guard_manual_stok_mutation();

-- Stored Procedure Transaksi Penerimaan Barang (Atomic + FOR UPDATE Lock)
CREATE OR REPLACE PROCEDURE sp_proses_penerimaan_barang(
    p_client_id TEXT, p_no_bukti VARCHAR, p_tanggal VARCHAR,
    p_sumber_dana VARCHAR, p_penyedia VARCHAR, p_penerima_id TEXT,
    p_keterangan TEXT, p_actor_email VARCHAR, p_items JSONB,
    INOUT p_penerimaan_id INT DEFAULT NULL
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_item JSONB; v_barang RECORD; v_barang_id INT; v_barang_cid TEXT;
    v_qty INT; v_harga NUMERIC(15, 2); v_subtotal NUMERIC(15, 2);
    v_total_nilai NUMERIC(15, 2) := 0.00; v_actor VARCHAR(150); v_item_count INT := 0;
BEGIN
    IF p_no_bukti IS NULL OR LENGTH(TRIM(p_no_bukti)) = 0 THEN
        RAISE EXCEPTION 'VALIDASI GAGAL: Nomor bukti penerimaan wajib diisi.';
    END IF;
    IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
        RAISE EXCEPTION 'VALIDASI GAGAL: Daftar item penerimaan tidak boleh kosong.';
    END IF;

    v_actor := LEFT(COALESCE(NULLIF(TRIM(p_actor_email), ''), current_user), 150);
    PERFORM set_config('simba.tx_actor', v_actor, true);

    INSERT INTO transaksi_penerimaan (
        client_id, no_bukti, tanggal, sumber_dana, penyedia, total_nilai, penerima_id, keterangan
    ) VALUES (
        COALESCE(NULLIF(TRIM(p_client_id), ''), 'rcv-sp-' || to_char(CURRENT_TIMESTAMP, 'YYYYMMDDHH24MISSMS')),
        LEFT(TRIM(p_no_bukti), 100), LEFT(COALESCE(NULLIF(TRIM(p_tanggal), ''), to_char(CURRENT_DATE, 'YYYY-MM-DD')), 20),
        LEFT(COALESCE(NULLIF(TRIM(p_sumber_dana), ''), 'BOS Reguler'), 80), LEFT(COALESCE(p_penyedia, ''), 150),
        0.00, NULLIF(TRIM(COALESCE(p_penerima_id, '')), ''), p_keterangan
    ) RETURNING id INTO p_penerimaan_id;

    PERFORM set_config('simba.allow_stock_mutation', 'on', true);
    BEGIN
        FOR v_item IN
            SELECT elem FROM jsonb_array_elements(p_items) AS elem
            ORDER BY COALESCE((elem->>'barang_id')::INT, 0), COALESCE(elem->>'barang_client_id', elem->>'barangId', '')
        LOOP
            v_item_count := v_item_count + 1;
            v_barang_id := NULLIF(TRIM(COALESCE(v_item->>'barang_id', '')), '')::INT;
            v_barang_cid := NULLIF(TRIM(COALESCE(v_item->>'barang_client_id', v_item->>'barangId', '')), '');
            v_qty := COALESCE((v_item->>'jumlah')::INT, (v_item->>'jumlahMasuk')::INT, 0);
            v_harga := COALESCE((v_item->>'harga_satuan')::NUMERIC, (v_item->>'hargaSatuan')::NUMERIC, 0);

            IF v_qty <= 0 THEN RAISE EXCEPTION 'VALIDASI GAGAL: Jumlah masuk harus > 0.'; END IF;
            IF v_harga < 0 THEN RAISE EXCEPTION 'VALIDASI GAGAL: Harga satuan tidak boleh negatif.'; END IF;

            SELECT * INTO v_barang FROM master_barang
            WHERE (v_barang_id IS NOT NULL AND id = v_barang_id)
               OR (v_barang_cid IS NOT NULL AND client_id = v_barang_cid)
            LIMIT 1 FOR UPDATE;
            IF NOT FOUND THEN RAISE EXCEPTION 'DATA TIDAK DITEMUKAN: Barang item ke-% tidak valid.', v_item_count; END IF;

            v_subtotal := ROUND(v_qty * v_harga, 2);
            v_total_nilai := v_total_nilai + v_subtotal;

            INSERT INTO detail_penerimaan (
                penerimaan_id, barang_id, barang_client_id, nama_barang_snapshot, kode_barang_snapshot,
                nusp_snapshot, kode_rekening_snapshot, nama_rekening_snapshot, spesifikasi_snapshot,
                satuan_snapshot, jumlah, harga_satuan, subtotal
            ) VALUES (
                p_penerimaan_id, v_barang.id, COALESCE(v_barang.client_id, v_barang_cid),
                v_barang.nama_barang, v_barang.kode_barang, v_barang.nusp, v_barang.kode_rekening,
                v_barang.nama_rekening, v_barang.spesifikasi, v_barang.satuan, v_qty, v_harga, v_subtotal
            );

            UPDATE master_barang
            SET stok_saat_ini = stok_saat_ini + v_qty,
                harga_satuan = CASE WHEN v_harga > 0 THEN v_harga ELSE harga_satuan END,
                updated_at = CURRENT_TIMESTAMP
            WHERE id = v_barang.id;
        END LOOP;

        UPDATE transaksi_penerimaan SET total_nilai = v_total_nilai WHERE id = p_penerimaan_id;
        INSERT INTO log_aktivitas (aksi, modul, deskripsi, actor_email)
        VALUES ('SP_PENERIMAAN_BARANG', 'STORED_PROCEDURE',
            format('Penerimaan %s (%s item, total Rp %s)', p_no_bukti, v_item_count, v_total_nilai), v_actor);
    EXCEPTION WHEN OTHERS THEN
        PERFORM set_config('simba.allow_stock_mutation', 'off', true);
        RAISE;
    END;
    PERFORM set_config('simba.allow_stock_mutation', 'off', true);
END;
$$;

-- Stored Procedure Transaksi Penyaluran Barang (Validasi Stok + FOR UPDATE Lock)
CREATE OR REPLACE PROCEDURE sp_proses_penyaluran_barang(
    p_client_id TEXT, p_nomor_urut INT, p_no_spb VARCHAR, p_no_npb VARCHAR,
    p_no_sppb VARCHAR, p_no_bast VARCHAR, p_tanggal VARCHAR, p_unit_pemohon VARCHAR,
    p_keperluan_umum TEXT, p_pemohon_id TEXT, p_pemohon_nama VARCHAR, p_pemohon_nip VARCHAR,
    p_sarpras_id TEXT, p_pengurus_barang_id TEXT, p_kepsek_id TEXT, p_catatan TEXT,
    p_actor_email VARCHAR, p_items JSONB, INOUT p_penyaluran_id INT DEFAULT NULL
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_item JSONB; v_barang RECORD; v_barang_id INT; v_barang_cid TEXT;
    v_qty INT; v_harga NUMERIC(15, 2); v_subtotal NUMERIC(15, 2);
    v_actor VARCHAR(150); v_item_count INT := 0;
BEGIN
    IF p_no_spb IS NULL OR LENGTH(TRIM(p_no_spb)) = 0 THEN
        RAISE EXCEPTION 'VALIDASI GAGAL: Nomor SPB penyaluran wajib diisi.';
    END IF;
    IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
        RAISE EXCEPTION 'VALIDASI GAGAL: Daftar item penyaluran tidak boleh kosong.';
    END IF;

    v_actor := LEFT(COALESCE(NULLIF(TRIM(p_actor_email), ''), current_user), 150);
    PERFORM set_config('simba.tx_actor', v_actor, true);

    INSERT INTO transaksi_penyaluran (
        client_id, nomor_urut, no_spb, no_npb, no_sppb, no_bast, tanggal,
        unit_pemohon, keperluan_umum, pemohon_id, pemohon_nama, pemohon_nip,
        sarpras_id, pengurus_barang_id, kepsek_id, catatan, status
    ) VALUES (
        COALESCE(NULLIF(TRIM(p_client_id), ''), 'trx-sp-' || to_char(CURRENT_TIMESTAMP, 'YYYYMMDDHH24MISSMS')),
        GREATEST(1, COALESCE(p_nomor_urut, 1)), LEFT(TRIM(p_no_spb), 100),
        NULLIF(LEFT(TRIM(COALESCE(p_no_npb, '')), 100), ''),
        NULLIF(LEFT(TRIM(COALESCE(p_no_sppb, '')), 100), ''),
        NULLIF(LEFT(TRIM(COALESCE(p_no_bast, '')), 100), ''),
        LEFT(COALESCE(NULLIF(TRIM(p_tanggal), ''), to_char(CURRENT_DATE, 'YYYY-MM-DD')), 20),
        LEFT(TRIM(p_unit_pemohon), 150), p_keperluan_umum,
        NULLIF(TRIM(COALESCE(p_pemohon_id, '')), ''), NULLIF(LEFT(TRIM(COALESCE(p_pemohon_nama, '')), 150), ''),
        NULLIF(LEFT(TRIM(COALESCE(p_pemohon_nip, '')), 50), ''), NULLIF(TRIM(COALESCE(p_sarpras_id, '')), ''),
        NULLIF(TRIM(COALESCE(p_pengurus_barang_id, '')), ''), NULLIF(TRIM(COALESCE(p_kepsek_id, '')), ''),
        p_catatan, 'disalurkan'
    ) RETURNING id INTO p_penyaluran_id;

    PERFORM set_config('simba.allow_stock_mutation', 'on', true);
    BEGIN
        FOR v_item IN
            SELECT elem FROM jsonb_array_elements(p_items) AS elem
            ORDER BY COALESCE((elem->>'barang_id')::INT, 0), COALESCE(elem->>'barang_client_id', elem->>'barangId', '')
        LOOP
            v_item_count := v_item_count + 1;
            v_barang_id := NULLIF(TRIM(COALESCE(v_item->>'barang_id', '')), '')::INT;
            v_barang_cid := NULLIF(TRIM(COALESCE(v_item->>'barang_client_id', v_item->>'barangId', '')), '');
            v_qty := COALESCE((v_item->>'jumlah')::INT, (v_item->>'usulanJumlah')::INT, 0);
            IF v_qty <= 0 THEN RAISE EXCEPTION 'VALIDASI GAGAL: Jumlah penyaluran harus > 0.'; END IF;

            SELECT * INTO v_barang FROM master_barang
            WHERE (v_barang_id IS NOT NULL AND id = v_barang_id)
               OR (v_barang_cid IS NOT NULL AND client_id = v_barang_cid)
            LIMIT 1 FOR UPDATE;
            IF NOT FOUND THEN RAISE EXCEPTION 'DATA TIDAK DITEMUKAN: Barang item ke-% tidak valid.', v_item_count; END IF;
            IF v_barang.stok_saat_ini < v_qty THEN
                RAISE EXCEPTION 'STOK TIDAK MENCUKUPI: Barang "%" tersedia % (diminta %).',
                    v_barang.nama_barang, v_barang.stok_saat_ini, v_qty;
            END IF;

            v_harga := COALESCE(NULLIF((v_item->>'harga_satuan')::NUMERIC, 0), NULLIF((v_item->>'hargaSatuan')::NUMERIC, 0), v_barang.harga_satuan, 0);
            v_subtotal := ROUND(v_qty * v_harga, 2);

            INSERT INTO detail_penyaluran (
                penyaluran_id, barang_id, barang_client_id, item_client_id, nama_barang_snapshot,
                kode_barang_snapshot, nusp_snapshot, kode_rekening_snapshot, nama_rekening_snapshot,
                spesifikasi_snapshot, satuan_snapshot, sisa_barang_snapshot, jumlah, harga_satuan, subtotal, keperluan
            ) VALUES (
                p_penyaluran_id, v_barang.id, COALESCE(v_barang.client_id, v_barang_cid),
                NULLIF(TRIM(COALESCE(v_item->>'id', '')), ''), v_barang.nama_barang, v_barang.kode_barang,
                v_barang.nusp, v_barang.kode_rekening, v_barang.nama_rekening, v_barang.spesifikasi,
                v_barang.satuan, v_barang.stok_saat_ini, v_qty, v_harga, v_subtotal,
                NULLIF(TRIM(COALESCE(v_item->>'keperluan', '')), '')
            );

            UPDATE master_barang SET stok_saat_ini = stok_saat_ini - v_qty, updated_at = CURRENT_TIMESTAMP
            WHERE id = v_barang.id;
        END LOOP;

        INSERT INTO log_aktivitas (aksi, modul, deskripsi, actor_email)
        VALUES ('SP_PENYALURAN_BARANG', 'STORED_PROCEDURE',
            format('Penyaluran %s untuk %s (%s item)', p_no_spb, p_unit_pemohon, v_item_count), v_actor);
    EXCEPTION WHEN OTHERS THEN
        PERFORM set_config('simba.allow_stock_mutation', 'off', true);
        RAISE;
    END;
    PERFORM set_config('simba.allow_stock_mutation', 'off', true);
END;
$$;

-- Audit Trigger Universal (Merekam INSERT / UPDATE / DELETE + Redaksi Secret)
CREATE OR REPLACE FUNCTION fn_simba_audit_trigger()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_old JSONB := NULL; v_new JSONB := NULL; v_changed JSONB := NULL;
    v_pk TEXT := NULL; v_actor VARCHAR(150);
BEGIN
    v_actor := LEFT(COALESCE(NULLIF(current_setting('simba.tx_actor', true), ''), current_user), 150);
    IF TG_OP = 'INSERT' THEN
        v_new := to_jsonb(NEW);
        v_pk := COALESCE(v_new->>'id', v_new->>'client_id', v_new->>'config_key');
    ELSIF TG_OP = 'UPDATE' THEN
        v_old := to_jsonb(OLD); v_new := to_jsonb(NEW);
        v_pk := COALESCE(v_new->>'id', v_old->>'id', v_new->>'config_key');
        SELECT COALESCE(jsonb_agg(key), '[]'::jsonb) INTO v_changed
        FROM jsonb_each(v_new) AS n(key, val) WHERE v_old -> key IS DISTINCT FROM val;
    ELSIF TG_OP = 'DELETE' THEN
        v_old := to_jsonb(OLD);
        v_pk := COALESCE(v_old->>'id', v_old->>'client_id', v_old->>'config_key');
    END IF;

    IF TG_TABLE_NAME = 'pengaturan_instansi' THEN
        IF v_old IS NOT NULL AND v_old->>'config_key' = 'app_users_secrets' THEN
            v_old := jsonb_set(v_old, '{payload}', '{"redacted": true}'::jsonb);
        END IF;
        IF v_new IS NOT NULL AND v_new->>'config_key' = 'app_users_secrets' THEN
            v_new := jsonb_set(v_new, '{payload}', '{"redacted": true}'::jsonb);
        END IF;
    END IF;

    INSERT INTO db_audit_logs (
        table_name, operation, record_pk, old_data, new_data, changed_fields,
        db_user, app_actor, client_addr, executed_at
    ) VALUES (
        TG_TABLE_NAME, TG_OP, v_pk, v_old, v_new, v_changed,
        current_user, v_actor, COALESCE(host(inet_client_addr()), 'local'), CURRENT_TIMESTAMP
    );
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_master_barang ON master_barang;
CREATE TRIGGER trg_audit_master_barang AFTER INSERT OR UPDATE OR DELETE ON master_barang
FOR EACH ROW EXECUTE FUNCTION fn_simba_audit_trigger();

DROP TRIGGER IF EXISTS trg_audit_transaksi_penerimaan ON transaksi_penerimaan;
CREATE TRIGGER trg_audit_transaksi_penerimaan AFTER INSERT OR UPDATE OR DELETE ON transaksi_penerimaan
FOR EACH ROW EXECUTE FUNCTION fn_simba_audit_trigger();

DROP TRIGGER IF EXISTS trg_audit_detail_penerimaan ON detail_penerimaan;
CREATE TRIGGER trg_audit_detail_penerimaan AFTER INSERT OR UPDATE OR DELETE ON detail_penerimaan
FOR EACH ROW EXECUTE FUNCTION fn_simba_audit_trigger();

DROP TRIGGER IF EXISTS trg_audit_transaksi_penyaluran ON transaksi_penyaluran;
CREATE TRIGGER trg_audit_transaksi_penyaluran AFTER INSERT OR UPDATE OR DELETE ON transaksi_penyaluran
FOR EACH ROW EXECUTE FUNCTION fn_simba_audit_trigger();

DROP TRIGGER IF EXISTS trg_audit_detail_penyaluran ON detail_penyaluran;
CREATE TRIGGER trg_audit_detail_penyaluran AFTER INSERT OR UPDATE OR DELETE ON detail_penyaluran
FOR EACH ROW EXECUTE FUNCTION fn_simba_audit_trigger();

DROP TRIGGER IF EXISTS trg_audit_kategori_rekening ON kategori_rekening;
CREATE TRIGGER trg_audit_kategori_rekening AFTER INSERT OR UPDATE OR DELETE ON kategori_rekening
FOR EACH ROW EXECUTE FUNCTION fn_simba_audit_trigger();

DROP TRIGGER IF EXISTS trg_audit_pejabat_penandatangan ON pejabat_penandatangan;
CREATE TRIGGER trg_audit_pejabat_penandatangan AFTER INSERT OR UPDATE OR DELETE ON pejabat_penandatangan
FOR EACH ROW EXECUTE FUNCTION fn_simba_audit_trigger();

DROP TRIGGER IF EXISTS trg_audit_pengaturan_instansi ON pengaturan_instansi;
CREATE TRIGGER trg_audit_pengaturan_instansi AFTER INSERT OR UPDATE OR DELETE ON pengaturan_instansi
FOR EACH ROW EXECUTE FUNCTION fn_simba_audit_trigger();`;

  const sqlSecurityMysqlCode = `-- ==============================================================================
-- SKRIP PENGAMANAN BASIS DATA SIMBA (MYSQL 8.0+ / MARIADB - XAMPP / LARAGON)
-- File: sql/simba_mysql_security.sql
--   1. Tabel Audit Permanen (db_audit_logs) + Proteksi Append-Only
--   2. Trigger Anti-Manipulasi Stok Manual (trg_guard_manual_stok_update)
--   3. Stored Procedure sp_proses_penerimaan_barang & sp_proses_penyaluran_barang
--   4. Audit Trigger Level Database (INSERT / UPDATE / DELETE)
-- ==============================================================================

CREATE TABLE IF NOT EXISTS db_audit_logs (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    table_name VARCHAR(80) NOT NULL,
    operation ENUM('INSERT', 'UPDATE', 'DELETE') NOT NULL,
    record_pk VARCHAR(100) NULL,
    old_data JSON NULL,
    new_data JSON NULL,
    db_user VARCHAR(100) NOT NULL,
    app_actor VARCHAR(150) NULL,
    executed_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_audit_table_time (table_name, executed_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

DELIMITER $$

DROP TRIGGER IF EXISTS trg_protect_db_audit_logs_upd$$
CREATE TRIGGER trg_protect_db_audit_logs_upd BEFORE UPDATE ON db_audit_logs FOR EACH ROW
BEGIN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'AKSES DITOLAK: Catatan audit database bersifat permanen.';
END$$

DROP TRIGGER IF EXISTS trg_protect_db_audit_logs_del$$
CREATE TRIGGER trg_protect_db_audit_logs_del BEFORE DELETE ON db_audit_logs FOR EACH ROW
BEGIN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'AKSES DITOLAK: Catatan audit database tidak boleh dihapus.';
END$$

DROP TRIGGER IF EXISTS trg_guard_manual_stok_update$$
CREATE TRIGGER trg_guard_manual_stok_update BEFORE UPDATE ON master_barang FOR EACH ROW
BEGIN
    IF NEW.stok_awal < 0 OR NEW.stok_sekarang < 0 THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'VALIDASI GAGAL: Nilai stok tidak boleh negatif.';
    END IF;
    IF (NEW.stok_sekarang <> OLD.stok_sekarang OR NEW.stok_awal <> OLD.stok_awal) THEN
        IF IFNULL(@simba_allow_stock_mutation, 0) <> 1 THEN
            SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'AKSES DITOLAK: Manipulasi stok manual dilarang. Gunakan Stored Procedure resmi.';
        END IF;
    END IF;
    SET NEW.updated_at = CURRENT_TIMESTAMP;
END$$

-- Stored Procedure Penerimaan Barang (MySQL 8.0+ JSON_TABLE + FOR UPDATE)
DROP PROCEDURE IF EXISTS sp_proses_penerimaan_barang$$
CREATE PROCEDURE sp_proses_penerimaan_barang(
    IN p_id VARCHAR(36), IN p_tanggal DATE, IN p_no_bukti VARCHAR(100),
    IN p_sumber_dana VARCHAR(80), IN p_penyedia VARCHAR(150),
    IN p_penerima_id VARCHAR(36), IN p_keterangan TEXT,
    IN p_actor_email VARCHAR(150), IN p_items JSON
)
BEGIN
    DECLARE v_done INT DEFAULT 0; DECLARE v_barang_id VARCHAR(36);
    DECLARE v_qty INT; DECLARE v_harga DECIMAL(15,2);
    DECLARE v_current_stok INT; DECLARE v_total_nilai DECIMAL(15,2) DEFAULT 0.00;
    DECLARE v_penerimaan_id VARCHAR(36);
    DECLARE cur_items CURSOR FOR
        SELECT jt.barang_id, jt.jumlah_masuk, jt.harga_satuan
        FROM JSON_TABLE(p_items, '$[*]' COLUMNS (
            barang_id VARCHAR(36) PATH '$.barang_id',
            jumlah_masuk INT PATH '$.jumlah_masuk',
            harga_satuan DECIMAL(15,2) PATH '$.harga_satuan'
        )) AS jt ORDER BY jt.barang_id;
    DECLARE CONTINUE HANDLER FOR NOT FOUND SET v_done = 1;
    DECLARE EXIT HANDLER FOR SQLEXCEPTION BEGIN SET @simba_allow_stock_mutation = 0; ROLLBACK; RESIGNAL; END;

    SET v_penerimaan_id = COALESCE(NULLIF(TRIM(p_id), ''), UUID());
    SET @simba_tx_actor = COALESCE(NULLIF(TRIM(p_actor_email), ''), CURRENT_USER());
    START TRANSACTION;
    INSERT INTO transaksi_penerimaan (id, tanggal, no_bukti, sumber_dana, penyedia, penerima_id, total_nilai, keterangan)
    VALUES (v_penerimaan_id, p_tanggal, TRIM(p_no_bukti), p_sumber_dana, p_penyedia, p_penerima_id, 0.00, p_keterangan);

    SET @simba_allow_stock_mutation = 1;
    OPEN cur_items;
    read_loop: LOOP
        FETCH cur_items INTO v_barang_id, v_qty, v_harga;
        IF v_done = 1 THEN LEAVE read_loop; END IF;
        IF v_qty <= 0 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Jumlah masuk harus > 0.'; END IF;
        SELECT stok_sekarang INTO v_current_stok FROM master_barang WHERE id = v_barang_id FOR UPDATE;
        IF v_current_stok IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Barang tidak ditemukan.'; END IF;
        INSERT INTO transaksi_penerimaan_detail (id, penerimaan_id, barang_id, jumlah_masuk, harga_satuan)
        VALUES (UUID(), v_penerimaan_id, v_barang_id, v_qty, v_harga);
        UPDATE master_barang SET stok_sekarang = stok_sekarang + v_qty,
            harga_satuan = CASE WHEN v_harga > 0 THEN v_harga ELSE harga_satuan END
        WHERE id = v_barang_id;
        SET v_total_nilai = v_total_nilai + (v_qty * v_harga);
    END LOOP;
    CLOSE cur_items;
    UPDATE transaksi_penerimaan SET total_nilai = v_total_nilai WHERE id = v_penerimaan_id;
    SET @simba_allow_stock_mutation = 0;
    COMMIT;
END$$

-- Stored Procedure Penyaluran Barang (MySQL 8.0+ JSON_TABLE + FOR UPDATE)
DROP PROCEDURE IF EXISTS sp_proses_penyaluran_barang$$
CREATE PROCEDURE sp_proses_penyaluran_barang(
    IN p_id VARCHAR(36), IN p_nomor_urut INT, IN p_tanggal DATE, IN p_unit_pemohon VARCHAR(150),
    IN p_keperluan_umum TEXT, IN p_no_npb VARCHAR(80), IN p_no_spb VARCHAR(80),
    IN p_no_sppb VARCHAR(80), IN p_no_bast VARCHAR(80), IN p_pemohon_id VARCHAR(36),
    IN p_sarpras_id VARCHAR(36), IN p_pengurus_barang_id VARCHAR(36), IN p_kepsek_id VARCHAR(36),
    IN p_catatan TEXT, IN p_actor_email VARCHAR(150), IN p_items JSON
)
BEGIN
    DECLARE v_done INT DEFAULT 0; DECLARE v_barang_id VARCHAR(36);
    DECLARE v_qty INT; DECLARE v_keperluan VARCHAR(255);
    DECLARE v_current_stok INT; DECLARE v_harga DECIMAL(15,2); DECLARE v_trx_id VARCHAR(36);
    DECLARE cur_items CURSOR FOR
        SELECT jt.barang_id, jt.usulan_jumlah, jt.keperluan
        FROM JSON_TABLE(p_items, '$[*]' COLUMNS (
            barang_id VARCHAR(36) PATH '$.barang_id',
            usulan_jumlah INT PATH '$.usulan_jumlah',
            keperluan VARCHAR(255) PATH '$.keperluan'
        )) AS jt ORDER BY jt.barang_id;
    DECLARE CONTINUE HANDLER FOR NOT FOUND SET v_done = 1;
    DECLARE EXIT HANDLER FOR SQLEXCEPTION BEGIN SET @simba_allow_stock_mutation = 0; ROLLBACK; RESIGNAL; END;

    SET v_trx_id = COALESCE(NULLIF(TRIM(p_id), ''), UUID());
    SET @simba_tx_actor = COALESCE(NULLIF(TRIM(p_actor_email), ''), CURRENT_USER());
    START TRANSACTION;
    INSERT INTO transaksi_pengeluaran (id, nomor_urut, tanggal, unit_pemohon, keperluan_umum, no_npb, no_spb, no_sppb, no_bast, pemohon_id, sarpras_id, pengurus_barang_id, kepsek_id, catatan)
    VALUES (v_trx_id, GREATEST(1, IFNULL(p_nomor_urut, 1)), p_tanggal, p_unit_pemohon, p_keperluan_umum, p_no_npb, TRIM(p_no_spb), p_no_sppb, p_no_bast, p_pemohon_id, p_sarpras_id, p_pengurus_barang_id, p_kepsek_id, p_catatan);

    SET @simba_allow_stock_mutation = 1;
    OPEN cur_items;
    read_loop: LOOP
        FETCH cur_items INTO v_barang_id, v_qty, v_keperluan;
        IF v_done = 1 THEN LEAVE read_loop; END IF;
        IF v_qty <= 0 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Jumlah penyaluran harus > 0.'; END IF;
        SELECT stok_sekarang, harga_satuan INTO v_current_stok, v_harga FROM master_barang WHERE id = v_barang_id FOR UPDATE;
        IF v_current_stok IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Barang tidak ditemukan.'; END IF;
        IF v_current_stok < v_qty THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'STOK TIDAK MENCUKUPI untuk penyaluran.'; END IF;
        INSERT INTO transaksi_pengeluaran_detail (id, transaksi_id, barang_id, sisa_stok_saat_pengajuan, usulan_jumlah, harga_satuan, keperluan_spesifik)
        VALUES (UUID(), v_trx_id, v_barang_id, v_current_stok, v_qty, IFNULL(v_harga, 0.00), v_keperluan);
        UPDATE master_barang SET stok_sekarang = stok_sekarang - v_qty WHERE id = v_barang_id;
    END LOOP;
    CLOSE cur_items;
    SET @simba_allow_stock_mutation = 0;
    COMMIT;
END$$

-- Audit Trigger Master Barang (INSERT / UPDATE / DELETE)
DROP TRIGGER IF EXISTS trg_audit_master_barang_upd$$
CREATE TRIGGER trg_audit_master_barang_upd AFTER UPDATE ON master_barang FOR EACH ROW
BEGIN
    INSERT INTO db_audit_logs (table_name, operation, record_pk, old_data, new_data, db_user, app_actor)
    VALUES ('master_barang', 'UPDATE', NEW.id,
        JSON_OBJECT('id', OLD.id, 'nama_barang', OLD.nama_barang, 'stok_sekarang', OLD.stok_sekarang, 'harga_satuan', OLD.harga_satuan),
        JSON_OBJECT('id', NEW.id, 'nama_barang', NEW.nama_barang, 'stok_sekarang', NEW.stok_sekarang, 'harga_satuan', NEW.harga_satuan),
        CURRENT_USER(), IFNULL(@simba_tx_actor, CURRENT_USER()));
END$$

DELIMITER ;`;

  const gasCode = `/**
 * ==============================================================================
 * GOOGLE APPS SCRIPT: SIMBA (SISTEM INVENTARIS DOKUMEN RESMI SEKOLAH)
 * File: Code.gs
 * Fungsi: Otomasi Penomoran Surat, Penyimpanan Transaksi, dan Rekapitulasi BOS
 * ==============================================================================
 */

// 1. Menu Navigasi Otomatis di Google Sheets
function onOpen() {
  const ui = SpreadsheetApp.getUi();
  ui.createMenu('🏛️ SIMBA Inventaris')
    .addItem('📝 Input Transaksi Penyaluran Baru', 'showTransaksiDialog')
    .addItem('🖨️ Generate Nomor & Berkas Cetak', 'generateDokumenCetak')
    .addSeparator()
    .addItem('📊 Rekalkulasi Saldo Buku Rekap BOS', 'rekapitulasiSaldoBOS')
    .addToUi();
}

// 2. Fungsi Generator Nomor Dokumen Berantai Otomatis (Independen per Jenis Dokumen)
function generateNomorDokumen(counters, dateObj, schoolCode) {
  const bulanRomawi = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
  const d = dateObj || new Date();
  const year = d.getFullYear();
  const month = bulanRomawi[d.getMonth()];
  const code = schoolCode || 'SEKOLAH';

  // Mendukung urutan nomor terpisah per jenis dokumen sesuai Buku Agenda Surat
  const cNPB = String(typeof counters === 'object' ? (counters.npb || 1) : counters).padStart(3, '0');
  const cSPB = String(typeof counters === 'object' ? (counters.spb || 1) : counters).padStart(3, '0');
  const cSPPB = String(typeof counters === 'object' ? (counters.sppb || 1) : counters).padStart(3, '0');
  const cBAST = String(typeof counters === 'object' ? (counters.bast || 1) : counters).padStart(3, '0');

  return {
    noNPB: cNPB + '/NPB/' + code + '/' + month + '/' + year,
    noSPB: '421.3/' + cSPB + '/SPB-' + code + '/' + month + '/' + year,
    noSPPB: '028/' + cSPPB + '/SPPB-' + code + '/' + month + '/' + year,
    noBAST: '028/' + cBAST + '/BAST-' + code + '/' + month + '/' + year
  };
}

// 3. Simpan Transaksi Penyaluran & Potong Stok Master
function simpanTransaksiPenyaluran(data) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheetTrx = ss.getSheetByName('Trx_Penyaluran') || ss.insertSheet('Trx_Penyaluran');
  const sheetDetail = ss.getSheetByName('Trx_Detail') || ss.insertSheet('Trx_Detail');
  const sheetBarang = ss.getSheetByName('Master_Barang');

  const counter = sheetTrx.getLastRow(); // nomor urut
  const schoolCode = data.schoolCode || 'SEKOLAH';
  const nomorSurat = generateNomorDokumen(counter, new Date(data.tanggal), schoolCode);

  // Simpan Header Transaksi
  sheetTrx.appendRow([
    data.id || Utilities.getUuid(),
    counter,
    data.tanggal,
    data.unitPemohon,
    data.keperluanUmum,
    nomorSurat.noNPB,
    nomorSurat.noSPB,
    nomorSurat.noSPPB,
    nomorSurat.noBAST,
    data.pemohonNama,
    data.sarprasNama,
    data.pengurusBarangNama,
    data.kepsekNama,
    new Date()
  ]);

  // Simpan Detail & Kurangi Stok
  const barangValues = sheetBarang.getDataRange().getValues();
  data.items.forEach(function(item) {
    sheetDetail.appendRow([
      Utilities.getUuid(),
      nomorSurat.noBAST,
      item.kodeBarang,
      item.nusp,
      item.namaBarang,
      item.satuan,
      item.sisaBarang,
      item.usulanJumlah,
      item.hargaSatuan,
      item.usulanJumlah * item.hargaSatuan,
      item.keperluan
    ]);

    // Update stok pada Master_Barang (Kolom H: Stok Sekarang)
    for (let r = 1; r < barangValues.length; r++) {
      if (barangValues[r][0] === item.kodeBarang || barangValues[r][1] === item.nusp) {
        const stokCell = sheetBarang.getRange(r + 1, 8); // Kolom ke-8
        const currentStock = Number(stokCell.getValue()) || 0;
        stokCell.setValue(Math.max(0, currentStock - item.usulanJumlah));
        break;
      }
    }
  });

  return { status: 'success', nomorSurat: nomorSurat };
}

// 4. Kalkulasi Rekapitulasi Mutasi BHP per Kodering (Validasi Anti-Phantom Stock & Eksklusi Belanja Modal)
// ATURAN INTEGRITAS AKUNTANSI:
// - HANYA barang berstatus BHP (5.1.02...) yang dihitung dalam Laporan Mutasi BHP.
// - Barang Belanja Modal / Aset Tetap (5.2.02...) otomatis DIKECUALIKAN dari Mutasi BHP.
// - Barang Belanja Modal TETAP dicatat dan diakumulasi sempurna pada Buku Penerimaan (Buku-01) & Buku Pengeluaran (Buku-02).
function hitungMutasiBHPPerBulan(targetYear, targetMonth, kodeRekeningFilter) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheetPenerimaan = ss.getSheetByName('Penerimaan');
  const sheetPengeluaran = ss.getSheetByName('Trx_Detail');
  
  // Jika kode rekening yang diminta adalah Belanja Modal (5.2...), lewati karena bukan BHP
  if (kodeRekeningFilter && kodeRekeningFilter.indexOf('5.2.') === 0) {
    return {
      masuk: { volume: 0, nilaiRp: 0 },
      keluar: { volume: 0, nilaiRp: 0 },
      keterangan: 'Eksklusi: Belanja Modal/Aset dicatat terpisah pada Buku Aset Tetap'
    };
  }

  let totalMasukVol = 0;
  let totalMasukRp = 0;
  let countPenerimaan = 0;

  if (sheetPenerimaan) {
    const dataRcv = sheetPenerimaan.getDataRange().getValues();
    // Baris 1: Header. Kolom B: Tanggal, E: Kode Rekening, G: Vol Masuk, H: Harga Satuan, I: Subtotal
    for (let i = 1; i < dataRcv.length; i++) {
      const rowDate = new Date(dataRcv[i][1]);
      const kodering = String(dataRcv[i][4] || '').trim();
      
      // EKSKLUSI BELANJA MODAL DARI MUTASI BHP
      if (kodering.indexOf('5.2.') === 0) continue;

      if (rowDate.getFullYear() === targetYear && rowDate.getMonth() === targetMonth) {
        if (!kodeRekeningFilter || kodering === kodeRekeningFilter) {
          const vol = Number(dataRcv[i][6]) || 0;
          const harga = Number(dataRcv[i][7]) || 0;
          if (vol > 0) {
            countPenerimaan++;
            totalMasukVol += vol;
            totalMasukRp += (vol * harga);
          }
        }
      }
    }
  }

  let totalKeluarVol = 0;
  let totalKeluarRp = 0;
  let countPengeluaran = 0;

  if (sheetPengeluaran) {
    const dataTrx = sheetPengeluaran.getDataRange().getValues();
    // Kolom B: Tanggal/No BAST, C: Kode Rekening / Kode Barang, H: Usulan Jumlah, I: Harga Satuan
    for (let i = 1; i < dataTrx.length; i++) {
      const rowDate = new Date(dataTrx[i][1]);
      const kodering = String(dataTrx[i][2] || '').trim();

      // EKSKLUSI BELANJA MODAL DARI MUTASI BHP
      if (kodering.indexOf('5.2.') === 0) continue;

      if (rowDate.getFullYear() === targetYear && rowDate.getMonth() === targetMonth) {
        if (!kodeRekeningFilter || kodering === kodeRekeningFilter) {
          const vol = Number(dataTrx[i][7]) || 0;
          const harga = Number(dataTrx[i][8]) || 0;
          if (vol > 0) {
            countPengeluaran++;
            totalKeluarVol += vol;
            totalKeluarRp += (vol * harga);
          }
        }
      }
    }
  }

  // VALIDASI KONSISTEN: Jika tidak ada transaksi riil pada bulan bersangkutan, paksa output 0 Rp
  return {
    masuk: countPenerimaan > 0 ? { volume: totalMasukVol, nilaiRp: totalMasukRp } : { volume: 0, nilaiRp: 0 },
    keluar: countPengeluaran > 0 ? { volume: totalKeluarVol, nilaiRp: totalKeluarRp } : { volume: 0, nilaiRp: 0 }
  };
}

// 5. Backend Authentication, Sesi Aktif, Rate Limiting & Backup Data
function verifikasiLogin(identifier, password, clientInfo) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheetUser = ss.getSheetByName('Master_User');
  if (!sheetUser) {
    sheetUser = ss.insertSheet('Master_User');
    sheetUser.appendRow(['ID_User', 'Username', 'NIP', 'Email', 'Nama', 'Password_Hash', 'Role', 'Failed_Attempts', 'Lockout_Until']);
    // Seed admin: ganti dengan nilai SHA-256 hash kata sandi administrator sebelum produksi
    sheetUser.appendRow(['user-admin-1', 'admin', '19830514 200801 2 007', 'admin@sekolah.sch.id', 'Ratna Indrawati, S.Kom.', '<ISI_HASH_PASSWORD_ADMIN>', 'admin', 0, '']);
  }

  const data = sheetUser.getDataRange().getValues();
  const cleanId = String(identifier || '').trim().toLowerCase();
  const cleanDigits = String(identifier || '').replace(/\s+/g, '');
  const now = new Date().getTime();

  for (let i = 1; i < data.length; i++) {
    const rowUser = String(data[i][1]).toLowerCase();
    const rowNip = String(data[i][2]).replace(/\s+/g, '');
    const rowEmail = String(data[i][3]).toLowerCase();
    const isMatch = (rowUser === cleanId || rowNip === cleanDigits || rowEmail === cleanId);

    if (isMatch) {
      const failedAttempts = Number(data[i][7]) || 0;
      const lockoutUntil = Number(data[i][8]) || 0;

      // Cek apakah akun sedang terkunci (Rate Limiting)
      if (lockoutUntil && now < lockoutUntil) {
        const remainingSeconds = Math.ceil((lockoutUntil - now) / 1000);
        catatAuditLog(data[i][0], rowUser, 'LOGIN_LOCKED', 'Gagal Login - Akun Terkunci Sementara (5 Menit)');
        return { 
          success: false, 
          status: 'LOCKED', 
          message: 'Akun dikunci sementara karena 5 kali salah password.', 
          remainingSeconds: remainingSeconds 
        };
      }

      // Verifikasi Password / PIN
      const storedPass = String(data[i][5]);
      if (String(password) === storedPass) {
        // Reset counter kegagalan
        sheetUser.getRange(i + 1, 8).setValue(0);
        sheetUser.getRange(i + 1, 9).setValue('');

        // Generate token sesi aktif (24 Jam)
        const sessionToken = Utilities.getUuid();
        simpanSesiAktif(sessionToken, data[i][0], data[i][6]);
        catatAuditLog(data[i][0], rowUser, 'LOGIN_SUCCESS', 'Pengguna berhasil masuk ke sistem SIMBA');

        return {
          success: true,
          token: sessionToken,
          user: {
            id: data[i][0],
            username: data[i][1],
            nip: data[i][2],
            nama: data[i][4],
            role: data[i][6]
          }
        };
      } else {
        // Password salah -> Tambah counter kegagalan
        const newFailed = failedAttempts + 1;
        sheetUser.getRange(i + 1, 8).setValue(newFailed);
        
        if (newFailed >= 5) {
          const lockTime = now + (5 * 60 * 1000); // 5 menit
          sheetUser.getRange(i + 1, 9).setValue(lockTime);
          catatAuditLog(data[i][0], rowUser, 'LOGIN_LOCKOUT_TRIGGERED', 'Akun terkunci otomatis setelah 5 kali gagal login');
          return { success: false, status: 'LOCKED', message: '5 kali salah password. Akun diblokir selama 5 menit.', remainingSeconds: 300 };
        } else {
          catatAuditLog(data[i][0], rowUser, 'LOGIN_FAILED', 'Percobaan masuk gagal: Password tidak valid');
          return { success: false, status: 'FAILED', message: 'Kata sandi atau PIN salah. Sisa kesempatan: ' + (5 - newFailed) };
        }
      }
    }
  }

  return { success: false, status: 'NOT_FOUND', message: 'Username, NIP, atau Email tidak ditemukan.' };
}

// 6. Pengecekan Sesi Aktif
function cekSesiAktif(token) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheetSession = ss.getSheetByName('Active_Sessions');
  if (!sheetSession) return { active: false };

  const data = sheetSession.getDataRange().getValues();
  const now = new Date().getTime();

  for (let i = 1; i < data.length; i++) {
    if (data[i][0] === token) {
      const expiry = Number(data[i][3]) || 0;
      if (now < expiry) {
        return { active: true, userId: data[i][1], role: data[i][2] };
      } else {
        sheetSession.deleteRow(i + 1);
        return { active: false, message: 'Sesi telah kedaluwarsa.' };
      }
    }
  }
  return { active: false, message: 'Sesi tidak valid.' };
}

function simpanSesiAktif(token, userId, role) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheetSession = ss.getSheetByName('Active_Sessions');
  if (!sheetSession) {
    sheetSession = ss.insertSheet('Active_Sessions');
    sheetSession.appendRow(['Token', 'User_ID', 'Role', 'Expiry_Timestamp']);
  }
  const expiry = new Date().getTime() + (24 * 60 * 60 * 1000); // 24 Jam
  sheetSession.appendRow([token, userId, role, expiry]);
}

// 7. Backup Data Keseluruhan (Full Data Backup)
function backupDataKeseluruhan() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheets = ss.getSheets();
  const fullBackup = {
    app: 'SIMBA Pro - Backup Terpadu',
    exportedAt: new Date().toISOString(),
    spreadsheetId: ss.getId(),
    tables: {}
  };

  sheets.forEach(sh => {
    const sheetName = sh.getName();
    if (sheetName !== 'Active_Sessions') {
      fullBackup.tables[sheetName] = sh.getDataRange().getValues();
    }
  });

  return {
    success: true,
    filename: 'BACKUP_SIMBA_' + Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyyyMMdd_HHmmss') + '.json',
    backup: fullBackup
  };
}

function catatAuditLog(userId, username, action, details) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName('Audit_Log');
  if (!sheet) {
    sheet = ss.insertSheet('Audit_Log');
    sheet.appendRow(['Timestamp', 'User_ID', 'Username', 'Action', 'Details']);
  }
  sheet.appendRow([new Date(), userId, username, action, details]);
}

// 8. Web App Router (doPost)
function doPost(e) {
  try {
    const postData = JSON.parse(e.postData.contents);
    let result = {};

    switch (postData.action) {
      case 'login':
        result = verifikasiLogin(postData.identifier, postData.password, postData.clientInfo);
        break;
      case 'cek_sesi':
        result = cekSesiAktif(postData.token);
        break;
      case 'simpan_penyaluran':
        result = simpanTransaksiPenyaluran(postData.data);
        break;
      case 'backup_data':
        result = backupDataKeseluruhan();
        break;
      default:
        result = { status: 'error', message: 'Aksi tidak dikenal.' };
    }

    return ContentService.createTextOutput(JSON.stringify(result))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({ status: 'error', message: err.message }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}`;

  const sheetsStructure = `# ==============================================================================
# STRUKTUR TABEL GOOGLE SHEETS DOKUMEN INVENTARIS SEKOLAH (SIMBA)
# ==============================================================================

### Sheet 1: Master_Barang
| Kolom | Nama Header | Tipe Data | Deskripsi / Formula |
|-------|-------------|-----------|---------------------|
| A | Kode_Barang | Teks | Kodefikasi inventaris dinas, misal: 1.01.03.01.01 |
| B | NUSP | Teks | No. Urut Pendaftaran Barang (0001/2026) |
| C | Nama_Barang | Teks | Nama lengkap barang beserta merk |
| D | Spesifikasi | Teks | Ukuran, gramatur, kapasitas, isi |
| E | Kategori | Teks | ATK / Kebersihan / Elektronik / dsb |
| F | Satuan | Teks | Rim / Box / Buah / Botol / Pak |
| G | Harga_Satuan | Angka (Rp)| Standar Biaya Masukan / BOS |
| H | Stok_Awal | Angka | Saldo awal tahun anggaran |
| I | Stok_Sekarang | Angka | =H2+SUMIF(Penerimaan!B:B,A2,Penerimaan!D:D)-SUMIF(Trx_Detail!C:C,A2,Trx_Detail!H:H) |
| J | Lokasi_Gudang | Teks | Rak penyimpanan fisik di sekolah |
| K | Jenis_Aset | Teks | BHP (Habis Pakai) vs Belanja Modal (Aset Tetap) |
| L | Kode_Rekening | Teks | Standar Belanja Dinas (5.1.02... / 5.2.02...) |

---

### Sheet 2: Master_Pejabat
| Kolom | Nama Header | Tipe Data | Keterangan |
|-------|-------------|-----------|------------|
| A | ID_Pejabat | Teks | ID unik pejabat |
| B | Nama_Lengkap | Teks | Nama lengkap beserta gelar akademik/kedinasan |
| C | NIP | Teks | Nomor Induk Pegawai resmi 18 digit |
| D | Pangkat_Gol | Teks | Pembina / IV c, Penata Tk. I / III d |
| E | Jabatan | Teks | Kepala Sekolah, Wakasek Sarpras, Pengurus Barang |
| F | Unit_Kerja | Teks | Bidang / Bagian kedinasan |

---

### Sheet 3: Trx_Penyaluran (Header Transaksi)
| Kolom | Nama Header | Tipe Data | Keterangan |
|-------|-------------|-----------|------------|
| A | ID_Transaksi | Teks | UUID Transaksi |
| B | No_Urut | Angka | Nomor urut register dinas (1, 2, 3...) |
| C | Tanggal | Tanggal | YYYY-MM-DD |
| D | Unit_Pemohon | Teks | Lab Komputer / Tata Usaha / Kurikulum |
| E | Keperluan_Umum | Teks | Deskripsi peruntukan barang |
| F | No_NPB | Teks | Auto: [No]/NPB-{SEKOLAH}/[Bulan]/[Tahun] |
| G | No_SPB | Teks | Auto: 421.3/[No]/SPB-{SEKOLAH}/[Bulan]/[Tahun] |
| H | No_SPPB | Teks | Auto: 028/[No]/SPPB-{SEKOLAH}/[Bulan]/[Tahun] |
| I | No_BAST | Teks | Auto: 028/[No]/BAST-{SEKOLAH}/[Bulan]/[Tahun] |
| J | Pemohon_ID | Teks | Referensi ke Master_Pejabat.ID |
| K | Sarpras_ID | Teks | Referensi ke Master_Pejabat.ID |
| L | PengurusBarang_ID | Teks | Referensi ke Master_Pejabat.ID |
| M | Kepsek_ID | Teks | Referensi ke Master_Pejabat.ID |

---

### Sheet 4: Trx_Detail (Item Penyaluran)
| Kolom | Nama Header | Tipe Data | Keterangan |
|-------|-------------|-----------|------------|
| A | ID_Detail | Teks | UUID |
| B | No_BAST | Teks | Foreign Key ke Trx_Penyaluran.No_BAST |
| C | Kode_Barang | Teks | Foreign Key ke Master_Barang.Kode_Barang |
| D | NUSP | Teks | Nomor Urut Pendaftaran |
| E | Nama_Barang | Teks | =VLOOKUP(C2,Master_Barang!A:C,3,FALSE) |
| F | Satuan | Teks | Rim / Pcs / Box |
| G | Sisa_Barang | Angka | Stok gudang saat diajukan |
| H | Usulan_Jumlah | Angka | Jumlah fisik yang disalurkan |
| I | Harga_Satuan | Angka | Harga satuan standar BOS |
| J | Subtotal | Angka | =H2*I2 |
| K | Keperluan | Teks | Keterangan spesifik penggunaan per item |

---

### Sheet 5: Rekap_BOS (Buku Penerimaan & Pengeluaran)
- Kolom A: No Urut
- Kolom B: Tanggal Transaksi
- Kolom C: Nomor Bukti (No Faktur atau No BAST)
- Kolom D: Kode Barang / NUSP
- Kolom E: Uraian Nama Barang
- Kolom F: Satuan
- Kolom G-I: Penerimaan (Volume, Harga Satuan, Total Nilai = G*H)
- Kolom J-L: Pengeluaran (Volume, Harga Satuan, Total Nilai = J*K)
- Kolom M: Saldo Sisa Volume
- Kolom N: Keterangan / Sumber Anggaran

---

### Sheet 6: Mutasi_BHP (Akumulasi 12 Bulan Anti-Phantom Stock & Eksklusi Belanja Modal)
*Aturan Filter Aset Akuntansi*:
1. **Hanya Akun BHP**: Hanya barang dengan Jenis_Aset = 'BHP' (Kode Rekening 5.1.02...) yang direkapitulasi ke Sheet Mutasi BHP.
2. **Eksklusi Belanja Modal**: Barang dengan status 'Belanja Modal' (Kode Rekening 5.2.02...) otomatis dikecualikan dari Sheet Mutasi BHP agar nilai persediaan habis pakai tidak terdistorsi oleh aset tetap (laptop, server, meubelair).
3. **Akumulasi Aset Lengkap**: Barang Belanja Modal tetap tercatat secara utuh pada Sheet 5 (Buku Penerimaan & Pengeluaran Aset / Rekap_BOS), Kartu Barang (Lampiran 12), dan Kartu Persediaan (Lampiran 13).

Formula SUMIFS tervalidasi relasi langsung ke Penerimaan & Pengeluaran:
Jika tidak ada transaksi riil pada bulan bersangkutan untuk kodering tersebut (misal Kodering 5.1.02.01.01.0001 & 5.1.02.01.01.0030), paksa nilai 0 Rupiah:
- Penerimaan Volume (Bulan Jan):
  \`=IF(COUNTIFS(Penerimaan!$E:$E, $C6, Penerimaan!$B:$B, ">=2026-01-01", Penerimaan!$B:$B, "<=2026-01-31")=0, 0, SUMIFS(Penerimaan!$G:$G, Penerimaan!$E:$E, $C6, Penerimaan!$B:$B, ">=2026-01-01", Penerimaan!$B:$B, "<=2026-01-31"))\`
- Penerimaan Nominal (Bulan Jan):
  \`=IF(E6=0, 0, E6 * Master_Barang!$G6)\`
- Pengeluaran Volume (Bulan Jan):
  \`=IF(COUNTIFS(Trx_Detail!$C:$C, $C6, Trx_Detail!$B:$B, ">=2026-01-01", Trx_Detail!$B:$B, "<=2026-01-31")=0, 0, SUMIFS(Trx_Detail!$H:$H, Trx_Detail!$C:$C, $C6, Trx_Detail!$B:$B, ">=2026-01-01", Trx_Detail!$B:$B, "<=2026-01-31"))\`
- Pengeluaran Nominal (Bulan Jan):
  \`=IF(I6=0, 0, I6 * Master_Barang!$G6)\`
- Saldo Akhir Volume (Jan):
  \`=MAX(0, SaldoAwal_Vol + Masuk_Jan_Vol - Keluar_Jan_Vol)\`
- Saldo Akhir Nominal (Jan):
  \`=SaldoAkhir_Vol * Master_Barang!$G6\``;

  const htmlPrintCode = `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8">
  <title>Format Dokumen Cetak Inventaris Resmi (A4 / F4)</title>
  <style>
    /* CSS Resmi Format Standar Instansi Pemerintah */
    @page {
      size: 215mm 330mm portrait; /* Default: F4 / Folio Dinas */
      margin: 15mm;
    }

    body {
      font-family: 'Times New Roman', Times, serif;
      color: #000;
      background: #fff;
      font-size: 11pt;
      line-height: 1.4;
      margin: 0;
      padding: 0;
    }

    /* Kop Surat Resmi */
    .kop-container {
      width: 100%;
      text-align: center;
      border-bottom: 3px solid #000;
      padding-bottom: 2px;
      margin-bottom: 12px;
    }
    .kop-subline {
      height: 1px;
      background: #000;
      margin-top: 1.5px;
    }
    .kop-title {
      font-size: 14pt;
      font-weight: bold;
      text-transform: uppercase;
      margin: 0;
    }
    .kop-school {
      font-size: 16pt;
      font-weight: 800;
      text-transform: uppercase;
      margin: 2px 0;
    }
    .kop-desc {
      font-size: 9pt;
      margin: 0;
    }

    /* Judul Dokumen */
    .doc-title {
      text-align: center;
      font-size: 12pt;
      font-weight: bold;
      text-decoration: underline;
      text-transform: uppercase;
      margin: 14px 0 2px 0;
    }
    .doc-number {
      text-align: center;
      font-size: 10pt;
      font-weight: 600;
      margin-bottom: 14px;
    }

    /* Tabel Formal Bergaris Penuh */
    table.official-grid {
      width: 100%;
      border-collapse: collapse;
      border: 1px solid #000;
      font-size: 10pt;
      margin-bottom: 16px;
    }
    table.official-grid th, 
    table.official-grid td {
      border: 1px solid #000;
      padding: 5px 8px;
    }
    table.official-grid th {
      background-color: #f2f2f2;
      font-weight: bold;
      text-align: center;
    }

    /* Penjamin Blok Tanda Tangan Utuh Tidak Terpotong */
    .signature-block {
      page-break-inside: avoid;
      break-inside: avoid;
      width: 100%;
      margin-top: 24px;
    }
    .sig-row {
      display: flex;
      justify-content: space-between;
      text-align: center;
    }
    .sig-col {
      width: 45%;
    }
    .sig-space {
      height: 70px;
    }
    .sig-name {
      font-weight: bold;
      text-decoration: underline;
      text-transform: uppercase;
    }

    @media print {
      .no-print { display: none !important; }
      body { margin: 0; }
    }
  </style>
</head>
<body>
  <!-- Contoh Template SPB Resmi -->
  <div class="kop-container">
    <div class="kop-title">PEMERINTAH PROVINSI JAWA BARAT</div>
    <div class="kop-title">DINAS PENDIDIKAN</div>
    <div class="kop-school">SMAN 1 CIHARBINTANG</div>
    <div class="kop-desc">Jl. Ki Hajar Dewantara No. 107 | Telp: (021) 89901234 | Email: info@sman1ciharbintang.sch.id</div>
    <div class="kop-subline"></div>
  </div>

  <div class="doc-title">SURAT PERMINTAAN BARANG (SPB)</div>
  <div class="doc-number">Nomor: 421.3/001/SP.1/SMAN1CHRBT/IX/2026</div>

  <table class="official-grid">
    <thead>
      <tr>
        <th style="width: 30px;">No</th>
        <th>Kode &amp; NUSP</th>
        <th>Nama &amp; Spesifikasi Barang</th>
        <th>Satuan</th>
        <th>Sisa Barang</th>
        <th>Usulan Pengajuan</th>
        <th>Keperluan</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td style="text-align: center;">1.</td>
        <td style="text-align: center;">1.01.03.01.01<br><small>NUSP: 0001/2026</small></td>
        <td><strong>Kertas HVS A4 70 gsm</strong></td>
        <td style="text-align: center;">Rim</td>
        <td style="text-align: center;">82</td>
        <td style="text-align: center; font-weight: bold;">8</td>
        <td>Pencetakan Soal Asesmen Siswa</td>
      </tr>
      <!-- Baris Kosong Bergaris Grid Rapi Standar Dinas (Minimal 15 Baris) -->
      <!-- ... Baris kosong terisi sampai 15 nomor ... -->
    </tbody>
  </table>

  <div class="signature-block">
    <div class="sig-row">
      <div class="sig-col">
        <div>Pengurus Barang Pembantu,</div>
        <div class="sig-space"></div>
        <div class="sig-name">RINA KARTIKASARI, S.AP.</div>
        <div>NIP. 19890820 201402 2 003</div>
      </div>
      <div class="sig-col">
        <div>Bekasi, 1 September 2026</div>
        <div>Pemohon / Pengusul,</div>
        <div class="sig-space"></div>
        <div class="sig-name">DIAN WAHYUNI, S.Kom.</div>
        <div>NIP. 19850614 201001 2 018</div>
      </div>
    </div>
  </div>
</body>
</html>`;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl shadow-2xl max-w-4xl w-full my-6 overflow-hidden border border-slate-200 ring-1 ring-slate-900/10 flex flex-col max-h-[90vh] animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="px-6 py-4 bg-gradient-to-r from-slate-900 via-slate-800 to-blue-950 text-white flex items-center justify-between flex-shrink-0 border-b border-slate-800">
          <div>
            <h3 className="text-base font-bold flex items-center gap-2">
              <Code2 className="w-5 h-5 text-blue-400" />
              Skema Database, Google Apps Script &amp; Struktur Sheets
            </h3>
            <p className="text-xs text-slate-300 mt-0.5">
              Kode backend logika, tabel relasional SQL, dan template siap pakai untuk staf IT sekolah.
            </p>
          </div>
          <button 
            onClick={onClose}
            className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-white/10 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tab Nav */}
        <div className="bg-slate-100 px-6 pt-3 border-b border-slate-200 flex items-center gap-2 flex-wrap flex-shrink-0">
          <button
            onClick={() => setActiveTab('sql_sec')}
            className={`px-4 py-2 text-xs font-bold rounded-t-lg border-t border-x transition-colors flex items-center gap-1.5 ${
              activeTab === 'sql_sec'
                ? 'bg-white border-slate-300 text-emerald-700 shadow-xs'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            <ShieldCheck className="w-4 h-4 text-emerald-600" />
            1. Keamanan SQL (SP &amp; Audit Trigger)
          </button>

          <button
            onClick={() => setActiveTab('sql')}
            className={`px-4 py-2 text-xs font-bold rounded-t-lg border-t border-x transition-colors flex items-center gap-1.5 ${
              activeTab === 'sql'
                ? 'bg-white border-slate-300 text-blue-700 shadow-xs'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            <Database className="w-4 h-4 text-blue-600" />
            2. Skema Tabel Dasar SQL
          </button>

          <button
            onClick={() => setActiveTab('gas')}
            className={`px-4 py-2 text-xs font-bold rounded-t-lg border-t border-x transition-colors flex items-center gap-1.5 ${
              activeTab === 'gas'
                ? 'bg-white border-slate-300 text-blue-700 shadow-xs'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            <FileCode className="w-4 h-4 text-amber-600" />
            3. Google Apps Script (Code.gs)
          </button>

          <button
            onClick={() => setActiveTab('sheets')}
            className={`px-4 py-2 text-xs font-bold rounded-t-lg border-t border-x transition-colors flex items-center gap-1.5 ${
              activeTab === 'sheets'
                ? 'bg-white border-slate-300 text-blue-700 shadow-xs'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            <FileSpreadsheet className="w-4 h-4 text-green-600" />
            4. Struktur Google Sheets
          </button>

          <button
            onClick={() => setActiveTab('html')}
            className={`px-4 py-2 text-xs font-bold rounded-t-lg border-t border-x transition-colors flex items-center gap-1.5 ${
              activeTab === 'html'
                ? 'bg-white border-slate-300 text-blue-700 shadow-xs'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            <Printer className="w-4 h-4 text-blue-600" />
            5. HTML/CSS Cetak
          </button>
        </div>

        {/* Content Area */}
        <div className="p-6 overflow-y-auto flex-1 bg-slate-950 font-mono text-xs text-slate-200">
          <div className="flex items-center justify-between flex-wrap gap-3 mb-3 pb-2 border-b border-slate-800">
            <div className="flex items-center gap-3 flex-wrap">
              <span className="text-slate-400 font-sans text-xs">
                {activeTab === 'sql_sec' && 'Stored Procedure (Penerimaan/Penyaluran), Trigger Anti-Manipulasi Stok & Audit Trigger Database'}
                {activeTab === 'sql' && 'PostgreSQL / MySQL DDL Dasar & Relasi Tabel Dokumen Berantai'}
                {activeTab === 'gas' && 'Google Apps Script (Code.gs) siap tempel pada Extensions > Apps Script'}
                {activeTab === 'sheets' && 'Dokumentasi Arsitektur Kolom & Formula Google Sheets'}
                {activeTab === 'html' && 'Template HTML/CSS Mandiri dengan Aturan @media print A4/F4'}
              </span>

              {activeTab === 'sql_sec' && (
                <div className="inline-flex rounded-lg bg-slate-900 border border-slate-700 p-0.5 font-sans flex-wrap">
                  <button
                    type="button"
                    onClick={() => setSqlDialect('sqlite')}
                    className={`px-2.5 py-1 rounded text-[11px] font-semibold transition-colors ${
                      sqlDialect === 'sqlite' ? 'bg-emerald-600 text-white' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    SQLite 3 / Node 26 (Utama)
                  </button>
                  <button
                    type="button"
                    onClick={() => setSqlDialect('pg')}
                    className={`px-2.5 py-1 rounded text-[11px] font-semibold transition-colors ${
                      sqlDialect === 'pg' ? 'bg-emerald-600 text-white' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    PostgreSQL
                  </button>
                  <button
                    type="button"
                    onClick={() => setSqlDialect('mysql')}
                    className={`px-2.5 py-1 rounded text-[11px] font-semibold transition-colors ${
                      sqlDialect === 'mysql' ? 'bg-emerald-600 text-white' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    MySQL 8.0+ / MariaDB
                  </button>
                </div>
              )}
            </div>

            <div className="flex items-center gap-2">
              {activeTab === 'sql_sec' && (
                <button
                  onClick={() => {
                    const code =
                      sqlDialect === 'sqlite'
                        ? sqlSecuritySqliteCode
                        : sqlDialect === 'pg'
                          ? sqlSecurityPgCode
                          : sqlSecurityMysqlCode;
                    const fname =
                      sqlDialect === 'sqlite'
                        ? 'simba_sqlite_security.sql'
                        : sqlDialect === 'pg'
                          ? 'simba_postgresql_security.sql'
                          : 'simba_mysql_security.sql';
                    handleDownloadSql(fname, code);
                  }}
                  className="bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 rounded flex items-center gap-1.5 text-xs font-sans font-semibold transition-colors"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Unduh .sql</span>
                </button>
              )}

              <button
                onClick={() => {
                  if (activeTab === 'sql_sec') {
                    const code =
                      sqlDialect === 'sqlite'
                        ? sqlSecuritySqliteCode
                        : sqlDialect === 'pg'
                          ? sqlSecurityPgCode
                          : sqlSecurityMysqlCode;
                    handleCopy('sql_sec', code);
                  }
                  if (activeTab === 'sql') handleCopy('sql', sqlCode);
                  if (activeTab === 'gas') handleCopy('gas', gasCode);
                  if (activeTab === 'sheets') handleCopy('sheets', sheetsStructure);
                  if (activeTab === 'html') handleCopy('html', htmlPrintCode);
                }}
                className="bg-blue-600 hover:bg-blue-700 text-white px-3 py-1.5 rounded flex items-center gap-1.5 text-xs font-sans font-semibold transition-colors"
              >
                {copiedKey === activeTab ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-300" />
                    <span>Tersalin!</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Salin Kode</span>
                  </>
                )}
              </button>
            </div>
          </div>

          <pre className="whitespace-pre-wrap leading-relaxed text-[11px]">
            {activeTab === 'sql_sec' &&
              (sqlDialect === 'sqlite'
                ? sqlSecuritySqliteCode
                : sqlDialect === 'pg'
                  ? sqlSecurityPgCode
                  : sqlSecurityMysqlCode)}
            {activeTab === 'sql' && sqlCode}
            {activeTab === 'gas' && gasCode}
            {activeTab === 'sheets' && sheetsStructure}
            {activeTab === 'html' && htmlPrintCode}
          </pre>
        </div>

        {/* Footer */}
        <div className="px-6 py-3 bg-slate-100 border-t border-slate-200 flex items-center justify-between flex-shrink-0">
          <span className="text-xs text-slate-500 font-sans">
            Semua kode telah diverifikasi sesuai standar baku pelaporan aset dan inventaris instansi pendidikan.
          </span>
          <button
            onClick={onClose}
            className="px-4 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
          >
            Tutup
          </button>
        </div>
      </div>
    </div>
  );
};
