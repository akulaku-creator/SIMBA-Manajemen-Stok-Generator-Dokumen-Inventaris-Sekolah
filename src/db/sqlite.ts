import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  DEFAULT_BARANG,
  DEFAULT_KATEGORI_LIST,
  DEFAULT_KOP_SURAT,
  DEFAULT_PEJABAT,
  DEFAULT_TRANSAKSI_PENERIMAAN,
  DEFAULT_TRANSAKSI_PENGELUARAN,
} from '../data/defaultData.ts';
import { DEFAULT_USERS } from '../data/defaultUsers.ts';
import { DEFAULT_NUMBERING_CONFIG } from '../utils/numberGenerator.ts';

let _db: DatabaseSync | null = null;
let _initialized = false;

export function getSqliteDbPath(): string {
  const configured = (process.env.SQLITE_DB_PATH || '').trim();
  if (configured) {
    return path.resolve(configured);
  }
  return path.resolve(process.cwd(), 'data', 'simba.db');
}

export function isDatabaseConfigured(): boolean {
  return true;
}

const SQLITE_SCHEMA_AND_TRIGGERS = `
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;
PRAGMA foreign_keys = ON;
PRAGMA busy_timeout = 5000;
PRAGMA temp_store = MEMORY;

CREATE TABLE IF NOT EXISTS _tx_guard (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    allow_stock_mutation INTEGER NOT NULL DEFAULT 0,
    tx_actor TEXT
);

INSERT OR IGNORE INTO _tx_guard (id, allow_stock_mutation, tx_actor) VALUES (1, 0, NULL);

CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    uid TEXT NOT NULL UNIQUE,
    email TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'user',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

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

CREATE TRIGGER IF NOT EXISTS trg_audit_kategori_rekening_ins
AFTER INSERT ON kategori_rekening
BEGIN
    INSERT INTO db_audit_logs (table_name, operation, record_pk, old_data, new_data, db_user, app_actor)
    VALUES (
        'kategori_rekening', 'INSERT', CAST(NEW.id AS TEXT), NULL,
        json_object('id', NEW.id, 'kode_rekening', NEW.kode_rekening, 'nama_kategori', NEW.nama_kategori, 'jenis_belanja', NEW.jenis_belanja),
        'sqlite', COALESCE((SELECT tx_actor FROM _tx_guard WHERE id = 1), 'sqlite')
    );
END;

CREATE TRIGGER IF NOT EXISTS trg_audit_kategori_rekening_del
AFTER DELETE ON kategori_rekening
BEGIN
    INSERT INTO db_audit_logs (table_name, operation, record_pk, old_data, new_data, db_user, app_actor)
    VALUES (
        'kategori_rekening', 'DELETE', CAST(OLD.id AS TEXT),
        json_object('id', OLD.id, 'kode_rekening', OLD.kode_rekening, 'nama_kategori', OLD.nama_kategori),
        NULL, 'sqlite', COALESCE((SELECT tx_actor FROM _tx_guard WHERE id = 1), 'sqlite')
    );
END;

CREATE TRIGGER IF NOT EXISTS trg_audit_pejabat_ins
AFTER INSERT ON pejabat_penandatangan
BEGIN
    INSERT INTO db_audit_logs (table_name, operation, record_pk, old_data, new_data, db_user, app_actor)
    VALUES (
        'pejabat_penandatangan', 'INSERT', CAST(NEW.id AS TEXT), NULL,
        json_object('id', NEW.id, 'peran', NEW.peran, 'nama_lengkap', NEW.nama_lengkap, 'nip', NEW.nip),
        'sqlite', COALESCE((SELECT tx_actor FROM _tx_guard WHERE id = 1), 'sqlite')
    );
END;

CREATE TRIGGER IF NOT EXISTS trg_audit_pejabat_del
AFTER DELETE ON pejabat_penandatangan
BEGIN
    INSERT INTO db_audit_logs (table_name, operation, record_pk, old_data, new_data, db_user, app_actor)
    VALUES (
        'pejabat_penandatangan', 'DELETE', CAST(OLD.id AS TEXT),
        json_object('id', OLD.id, 'peran', OLD.peran, 'nama_lengkap', OLD.nama_lengkap),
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

CREATE TRIGGER IF NOT EXISTS trg_audit_transaksi_penerimaan_upd
AFTER UPDATE ON transaksi_penerimaan
BEGIN
    INSERT INTO db_audit_logs (table_name, operation, record_pk, old_data, new_data, db_user, app_actor)
    VALUES (
        'transaksi_penerimaan', 'UPDATE', CAST(NEW.id AS TEXT),
        json_object('id', OLD.id, 'no_bukti', OLD.no_bukti, 'total_nilai', OLD.total_nilai),
        json_object('id', NEW.id, 'no_bukti', NEW.no_bukti, 'total_nilai', NEW.total_nilai),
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
`;

export function getSqliteDb(): DatabaseSync {
  if (!_db) {
    const dbPath = getSqliteDbPath();
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    _db = new DatabaseSync(dbPath);
    _db.exec(SQLITE_SCHEMA_AND_TRIGGERS);
  }
  return _db;
}

export function runInImmediateTransaction<T>(
  actorEmail: string,
  allowStockMutation: boolean,
  fn: (db: DatabaseSync) => T
): T {
  const db = getSqliteDb();
  const safeActor = (actorEmail || 'system').slice(0, 150);
  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare('UPDATE _tx_guard SET allow_stock_mutation = ?, tx_actor = ? WHERE id = 1').run(
      allowStockMutation ? 1 : 0,
      safeActor
    );
    const result = fn(db);
    db.prepare('UPDATE _tx_guard SET allow_stock_mutation = 0, tx_actor = NULL WHERE id = 1').run();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try {
      db.prepare('UPDATE _tx_guard SET allow_stock_mutation = 0, tx_actor = NULL WHERE id = 1').run();
    } catch {
      // ignore cleanup error during rollback
    }
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore if transaction already rolled back
    }
    throw err;
  }
}

function mapSeedPeran(role?: string, jabatan?: string): string {
  const r = (role || '').toLowerCase();
  const j = (jabatan || '').toLowerCase();
  if (r.includes('kepala') || j.includes('kepala sekolah')) return 'KEPALA_SEKOLAH';
  if (r.includes('bendahara') || j.includes('bendahara')) return 'BENDAHARA_BOS';
  if (r.includes('pengurus') || j.includes('pengurus barang')) return 'PENGURUS_BARANG';
  if (r.includes('sarpras') || j.includes('sarpras') || j.includes('wakasek')) return 'SARPRAS';
  if (r.includes('pemeriksa') || j.includes('pemeriksa')) return 'TIM_PEMERIKSA';
  return 'LAINNYA';
}

export function seedInitialSqliteDataIfEmpty(): { seeded: boolean } {
  const db = getSqliteDb();
  const counts = db
    .prepare(
      `SELECT
         (SELECT COUNT(*) FROM kategori_rekening) AS kat_cnt,
         (SELECT COUNT(*) FROM master_barang) AS brg_cnt,
         (SELECT COUNT(*) FROM pejabat_penandatangan) AS pej_cnt,
         (SELECT COUNT(*) FROM transaksi_penerimaan) AS rcv_cnt,
         (SELECT COUNT(*) FROM transaksi_penyaluran) AS out_cnt,
         (SELECT COUNT(*) FROM pengaturan_instansi WHERE config_key != 'app_users_secrets') AS cfg_cnt`
    )
    .get() as Record<string, number>;

  const alreadyHasData =
    (counts.kat_cnt || 0) > 0 ||
    (counts.brg_cnt || 0) > 0 ||
    (counts.pej_cnt || 0) > 0 ||
    (counts.rcv_cnt || 0) > 0 ||
    (counts.out_cnt || 0) > 0 ||
    (counts.cfg_cnt || 0) > 0;

  if (alreadyHasData) {
    return { seeded: false };
  }

  runInImmediateTransaction('system-seeder', true, (tx) => {
    const katCodeToId = new Map<string, number>();
    const katNameToId = new Map<string, number>();

    const insertKat = tx.prepare(
      `INSERT INTO kategori_rekening (client_id, kode_rekening, nama_kategori, jenis_belanja, prefix_kode, deskripsi)
       VALUES (?, ?, ?, ?, ?, ?)`
    );

    for (const k of DEFAULT_KATEGORI_LIST) {
      const info = insertKat.run(
        k.id,
        k.kodeRekening,
        k.nama,
        k.jenisDefault === 'Belanja Modal' ? 'MODAL' : 'BHP',
        k.prefixKode || null,
        k.deskripsi || null
      );
      const id = Number(info.lastInsertRowid);
      katCodeToId.set(k.kodeRekening, id);
      katNameToId.set(k.nama.toLowerCase(), id);
    }

    const barangClientToId = new Map<string, number>();
    const insertBarang = tx.prepare(
      `INSERT INTO master_barang (
        client_id, kode_barang, nusp, nama_barang, spesifikasi, satuan,
        harga_satuan, stok_awal, stok_saat_ini, lokasi_gudang,
        kategori_id, kode_rekening, nama_rekening, kategori_label, jenis_aset
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    for (const b of DEFAULT_BARANG) {
      const katId =
        katCodeToId.get(b.kodeRekening || '') ??
        katNameToId.get((b.kategori || b.namaRekening || '').toLowerCase()) ??
        null;
      const info = insertBarang.run(
        b.id,
        b.kodeBarang,
        b.nusp || null,
        b.namaBarang,
        b.spesifikasi || null,
        b.satuan,
        b.hargaSatuan,
        b.stokAwal,
        b.stokSekarang,
        b.lokasiGudang || null,
        katId,
        b.kodeRekening || null,
        b.namaRekening || null,
        b.kategori || null,
        b.jenisBarang === 'Belanja Modal' ? 'MODAL' : 'BHP'
      );
      barangClientToId.set(b.id, Number(info.lastInsertRowid));
    }

    const insertPejabat = tx.prepare(
      `INSERT INTO pejabat_penandatangan (
        client_id, peran, nama_lengkap, nip, pangkat_golongan, jabatan_label, unit_kerja, status_jabatan, aktif
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)`
    );
    for (const p of DEFAULT_PEJABAT) {
      insertPejabat.run(
        p.id,
        mapSeedPeran(p.role, p.jabatan),
        p.nama,
        p.nip || null,
        p.pangkatGolongan || null,
        p.jabatan || null,
        p.unitKerja || null,
        p.statusJabatan || 'Definitif'
      );
    }

    const insertRcv = tx.prepare(
      `INSERT INTO transaksi_penerimaan (client_id, no_bukti, tanggal, sumber_dana, penyedia, total_nilai, penerima_id, keterangan)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const insertRcvDetail = tx.prepare(
      `INSERT INTO detail_penerimaan (
        penerimaan_id, barang_id, barang_client_id, nama_barang_snapshot, kode_barang_snapshot,
        nusp_snapshot, kode_rekening_snapshot, nama_rekening_snapshot, spesifikasi_snapshot,
        satuan_snapshot, jumlah, harga_satuan, subtotal
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    for (const r of DEFAULT_TRANSAKSI_PENERIMAAN) {
      const info = insertRcv.run(
        r.id,
        r.noBukti,
        r.tanggal,
        r.sumberDana,
        r.penyedia,
        r.totalNilai,
        r.penerimaId || null,
        r.keterangan || null
      );
      const rcvId = Number(info.lastInsertRowid);
      for (const it of r.items) {
        const barangDbId = barangClientToId.get(it.barangId);
        if (!barangDbId) continue;
        insertRcvDetail.run(
          rcvId,
          barangDbId,
          it.barangId,
          it.namaBarang,
          it.kodeBarang,
          it.nusp || null,
          it.kodeRekening || null,
          it.namaRekening || null,
          it.spesifikasi || null,
          it.satuan,
          it.jumlahMasuk,
          it.hargaSatuan,
          it.subtotal
        );
      }
    }

    const insertOut = tx.prepare(
      `INSERT INTO transaksi_penyaluran (
        client_id, nomor_urut, no_spb, no_npb, no_sppb, no_bast, tanggal,
        unit_pemohon, keperluan_umum, pemohon_id, sarpras_id, pengurus_barang_id, kepsek_id, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'disalurkan')`
    );
    const insertOutDetail = tx.prepare(
      `INSERT INTO detail_penyaluran (
        penyaluran_id, barang_id, barang_client_id, item_client_id, nama_barang_snapshot,
        kode_barang_snapshot, nusp_snapshot, kode_rekening_snapshot, nama_rekening_snapshot,
        spesifikasi_snapshot, satuan_snapshot, sisa_barang_snapshot, jumlah, harga_satuan, subtotal, keperluan
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    for (const t of DEFAULT_TRANSAKSI_PENGELUARAN) {
      const info = insertOut.run(
        t.id,
        t.nomorUrut,
        t.noSPB,
        t.noNPB || null,
        t.noSPPB || null,
        t.noBAST || null,
        t.tanggal,
        t.unitPemohon,
        t.keperluanUmum || null,
        t.pemohonId || null,
        t.sarprasId || null,
        t.pengurusBarangId || null,
        t.kepsekId || null
      );
      const outId = Number(info.lastInsertRowid);
      for (const it of t.items) {
        const barangDbId = barangClientToId.get(it.barangId);
        if (!barangDbId) continue;
        insertOutDetail.run(
          outId,
          barangDbId,
          it.barangId,
          it.id,
          it.namaBarang,
          it.kodeBarang,
          it.nusp || null,
          it.kodeRekening || null,
          it.namaRekening || null,
          it.spesifikasi || null,
          it.satuan,
          it.sisaBarang,
          it.usulanJumlah,
          it.hargaSatuan,
          it.usulanJumlah * it.hargaSatuan,
          it.keperluan || null
        );
      }
    }

    const upsertSetting = tx.prepare(
      `INSERT INTO pengaturan_instansi (config_key, payload, updated_at)
       VALUES (?, ?, datetime('now'))
       ON CONFLICT(config_key) DO UPDATE SET payload = excluded.payload, updated_at = datetime('now')`
    );
    upsertSetting.run('kop_surat', JSON.stringify(DEFAULT_KOP_SURAT));
    upsertSetting.run('numbering', JSON.stringify(DEFAULT_NUMBERING_CONFIG));
    upsertSetting.run('app_users', JSON.stringify(DEFAULT_USERS));

    tx.prepare(
      `INSERT INTO log_aktivitas (aksi, modul, deskripsi, actor_email) VALUES (?, ?, ?, ?)`
    ).run(
      'INITIAL_SEED',
      'SQLITE_BOOTSTRAP',
      `Inisialisasi awal SQLite berhasil: ${DEFAULT_KATEGORI_LIST.length} kategori, ${DEFAULT_BARANG.length} barang, ${DEFAULT_USERS.length} pengguna standar.`,
      'system-seeder'
    );
  });

  return { seeded: true };
}

export function initSqliteDatabase(): { dbPath: string; seeded: boolean } {
  const dbPath = getSqliteDbPath();
  if (!_initialized) {
    getSqliteDb();
    const res = seedInitialSqliteDataIfEmpty();
    _initialized = true;
    return { dbPath, seeded: res.seeded };
  }
  return { dbPath, seeded: false };
}
