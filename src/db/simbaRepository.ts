import { getSqliteDb, runInImmediateTransaction } from './index.ts';
import { sanitizeImageUrl, stripPrototypePollution } from '../utils/urlSanitizer.ts';
import {
  hashServerCredential,
  verifyEnvPasscode,
  verifyServerCredential,
} from '../lib/localSessionToken.ts';
import { DEFAULT_USERS } from '../data/defaultUsers.ts';

const MAX_COLLECTION_ITEMS = 10000;
const APP_USERS_KEY = 'app_users';
const APP_USER_SECRETS_KEY = 'app_users_secrets';

export class ForbiddenError extends Error {
  status = 403;
}

export class ValidationError extends Error {
  status = 400;
}

export interface SimbaSnapshotPayload {
  kategoriList?: any[];
  masterBarang?: any[];
  pejabatList?: any[];
  penerimaanList?: any[];
  transaksiList?: any[];
  kopConfig?: any;
  numberingConfig?: any;
  userList?: any[];
}

export interface SyncActorContext {
  email: string;
  role: 'admin' | 'operator' | 'user';
  uid: string;
}

function safeNonNegNumber(value: unknown, fallback = 0): number {
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) return fallback;
  return num;
}

function safeNonNegInt(value: unknown, fallback = 0): number {
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) return fallback;
  return Math.round(num);
}

function safeJsonParse<T = any>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || !raw.trim()) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function sanitizeClientUsersList(rawUsers: any[]): any[] {
  if (!Array.isArray(rawUsers)) return [];
  return rawUsers.slice(0, 500).map((raw, idx) => {
    const clean = stripPrototypePollution(raw || {});
    const roleVal =
      clean.role === 'admin' || clean.role === 'operator' || clean.role === 'pengguna'
        ? clean.role
        : 'pengguna';
    return {
      id: String(clean.id || `user-${idx + 1}`).slice(0, 100),
      sekolah_id: clean.sekolah_id ? String(clean.sekolah_id).slice(0, 100) : undefined,
      nama: String(clean.nama || 'Pengguna').slice(0, 150),
      username: String(clean.username || `user${idx + 1}`).slice(0, 80),
      role: roleVal,
      // Never persist or emit plaintext password/pin
      passwordHash:
        typeof clean.passwordHash === 'string' && clean.passwordHash.startsWith('sha256$')
          ? clean.passwordHash.slice(0, 160)
          : undefined,
      requiresPasswordSetup: Boolean(clean.requiresPasswordSetup ?? !clean.passwordHash),
      nip: clean.nip ? String(clean.nip).slice(0, 50) : undefined,
      jabatan: clean.jabatan ? String(clean.jabatan).slice(0, 150) : undefined,
      unitKerja: clean.unitKerja ? String(clean.unitKerja).slice(0, 150) : undefined,
      email: clean.email ? String(clean.email).slice(0, 150) : undefined,
      avatarColor: clean.avatarColor ? String(clean.avatarColor).slice(0, 50) : undefined,
    };
  });
}

function stripSecretsForBootstrapResponse(rawUsers: any[] | null): any[] | null {
  if (!Array.isArray(rawUsers)) return null;
  return rawUsers.map((u) => ({
    id: u.id,
    sekolah_id: u.sekolah_id,
    nama: u.nama,
    username: u.username,
    role: u.role,
    requiresPasswordSetup: Boolean(u.requiresPasswordSetup),
    nip: u.nip,
    jabatan: u.jabatan,
    unitKerja: u.unitKerja,
    email: u.email,
    avatarColor: u.avatarColor,
  }));
}

function sanitizeKopConfig(rawKop: unknown): Record<string, any> | null {
  if (!rawKop || typeof rawKop !== 'object') return null;
  const clean = stripPrototypePollution(rawKop as Record<string, any>);
  return {
    ...clean,
    logoUrl: sanitizeImageUrl(clean.logoUrl),
    logoProvinsiUrl: sanitizeImageUrl(clean.logoProvinsiUrl),
    logoSekolahUrl: sanitizeImageUrl(clean.logoSekolahUrl),
    stempelUrl: sanitizeImageUrl(clean.stempelUrl),
  };
}

function mapPeranToDb(role?: string, jabatan?: string): string {
  const r = (role || '').toLowerCase();
  const j = (jabatan || '').toLowerCase();
  if (r.includes('kepala') || j.includes('kepala sekolah')) return 'KEPALA_SEKOLAH';
  if (r.includes('bendahara') || j.includes('bendahara')) return 'BENDAHARA_BOS';
  if (r.includes('pengurus') || j.includes('pengurus barang')) return 'PENGURUS_BARANG';
  if (r.includes('sarpras') || j.includes('sarpras') || j.includes('wakasek')) return 'SARPRAS';
  if (r.includes('pemeriksa') || j.includes('pemeriksa')) return 'TIM_PEMERIKSA';
  return 'LAINNYA';
}

function mapPeranToRole(peran: string): string {
  switch (peran) {
    case 'KEPALA_SEKOLAH':
      return 'kepala_sekolah';
    case 'BENDAHARA_BOS':
      return 'bendahara_bos';
    case 'PENGURUS_BARANG':
      return 'pengurus_barang';
    case 'SARPRAS':
      return 'sarpras';
    default:
      return '';
  }
}

export async function getBootstrapData() {
  try {
    const db = getSqliteDb();

    const katRows = db.prepare('SELECT * FROM kategori_rekening ORDER BY id ASC').all() as any[];
    const barangRows = db.prepare('SELECT * FROM master_barang ORDER BY id ASC').all() as any[];
    const pejabatRows = db.prepare('SELECT * FROM pejabat_penandatangan ORDER BY id ASC').all() as any[];
    const rcvRows = db
      .prepare('SELECT * FROM transaksi_penerimaan ORDER BY tanggal DESC, id DESC')
      .all() as any[];
    const rcvDetailRows = db.prepare('SELECT * FROM detail_penerimaan ORDER BY id ASC').all() as any[];
    const outRows = db
      .prepare('SELECT * FROM transaksi_penyaluran ORDER BY nomor_urut DESC, id DESC')
      .all() as any[];
    const outDetailRows = db.prepare('SELECT * FROM detail_penyaluran ORDER BY id ASC').all() as any[];
    const settingRows = db.prepare('SELECT * FROM pengaturan_instansi').all() as any[];
    const logRows = db
      .prepare('SELECT * FROM log_aktivitas ORDER BY created_at DESC, id DESC LIMIT 50')
      .all() as any[];

    const hasExistingData =
      katRows.length > 0 ||
      barangRows.length > 0 ||
      pejabatRows.length > 0 ||
      rcvRows.length > 0 ||
      outRows.length > 0 ||
      settingRows.some((s) => s.config_key !== APP_USER_SECRETS_KEY);

    const kategoriList = katRows.map((k) => ({
      id: k.client_id || `kat-db-${k.id}`,
      nama: k.nama_kategori,
      kodeRekening: k.kode_rekening,
      namaRekening: k.nama_kategori,
      jenisDefault: k.jenis_belanja === 'MODAL' ? 'Belanja Modal' : 'BHP',
      prefixKode: k.prefix_kode || undefined,
      deskripsi: k.deskripsi || undefined,
    }));

    const barangIdToClientId = new Map<number, string>();
    const masterBarangList = barangRows.map((b) => {
      const cid = b.client_id || `brg-db-${b.id}`;
      barangIdToClientId.set(Number(b.id), cid);
      return {
        id: cid,
        kodeBarang: b.kode_barang,
        nusp: b.nusp || '',
        namaBarang: b.nama_barang,
        spesifikasi: b.spesifikasi || '',
        kodeRekening: b.kode_rekening || '',
        namaRekening: b.nama_rekening || b.kategori_label || '',
        kategori: b.kategori_label || b.nama_rekening || '',
        satuan: b.satuan,
        hargaSatuan: Number(b.harga_satuan || 0),
        stokAwal: Number(b.stok_awal || 0),
        stokSekarang: Number(b.stok_saat_ini || 0),
        lokasiGudang: b.lokasi_gudang || '',
        jenisBarang: b.jenis_aset === 'MODAL' ? 'Belanja Modal' : 'BHP',
      };
    });

    const pejabatList = pejabatRows.map((p) => ({
      id: p.client_id || `pej-db-${p.id}`,
      nama: p.nama_lengkap,
      nip: p.nip || '',
      pangkatGolongan: p.pangkat_golongan || '',
      jabatan: p.jabatan_label || '',
      unitKerja: p.unit_kerja || '',
      role: mapPeranToRole(p.peran) || undefined,
      peran: p.peran,
      statusJabatan: (p.status_jabatan as any) || 'Definitif',
      tandaTanganUrl: sanitizeImageUrl(p.ttd_png_path) || undefined,
    }));

    const rcvDetailsMap = new Map<number, any[]>();
    for (const d of rcvDetailRows) {
      const pid = Number(d.penerimaan_id);
      const arr = rcvDetailsMap.get(pid) || [];
      arr.push(d);
      rcvDetailsMap.set(pid, arr);
    }

    const penerimaanList = rcvRows.map((r) => {
      const details = rcvDetailsMap.get(Number(r.id)) || [];
      return {
        id: r.client_id || `rcv-db-${r.id}`,
        tanggal: r.tanggal,
        noBukti: r.no_bukti,
        sumberDana: r.sumber_dana,
        penyedia: r.penyedia,
        totalNilai: Number(r.total_nilai || 0),
        penerimaId: r.penerima_id || '',
        keterangan: r.keterangan || '',
        items: details.map((d) => ({
          barangId: d.barang_client_id || barangIdToClientId.get(Number(d.barang_id)) || `brg-db-${d.barang_id}`,
          namaBarang: d.nama_barang_snapshot || '',
          kodeBarang: d.kode_barang_snapshot || '',
          nusp: d.nusp_snapshot || '',
          kodeRekening: d.kode_rekening_snapshot || '',
          namaRekening: d.nama_rekening_snapshot || '',
          spesifikasi: d.spesifikasi_snapshot || '',
          satuan: d.satuan_snapshot || '',
          jumlahMasuk: Number(d.jumlah || 0),
          hargaSatuan: Number(d.harga_satuan || 0),
          subtotal: Number(d.subtotal || 0),
        })),
      };
    });

    const outDetailsMap = new Map<number, any[]>();
    for (const d of outDetailRows) {
      const pid = Number(d.penyaluran_id);
      const arr = outDetailsMap.get(pid) || [];
      arr.push(d);
      outDetailsMap.set(pid, arr);
    }

    const transaksiList = outRows.map((t) => {
      const details = outDetailsMap.get(Number(t.id)) || [];
      return {
        id: t.client_id || `trx-db-${t.id}`,
        nomorUrut: Number(t.nomor_urut || 1),
        tanggal: t.tanggal,
        unitPemohon: t.unit_pemohon,
        keperluanUmum: t.keperluan_umum || '',
        noNPB: t.no_npb || '',
        noSPB: t.no_spb,
        noSPPB: t.no_sppb || '',
        noBAST: t.no_bast || '',
        pemohonId: t.pemohon_id || '',
        pemohonNama: t.pemohon_nama || undefined,
        pemohonNip: t.pemohon_nip || undefined,
        sarprasId: t.sarpras_id || '',
        pengurusBarangId: t.pengurus_barang_id || '',
        kepsekId: t.kepsek_id || '',
        catatan: t.catatan || '',
        status: (t.status as any) || 'disalurkan',
        createdAt: t.created_at || new Date().toISOString(),
        items: details.map((d, idx) => ({
          id: d.item_client_id || `item-db-${d.id}-${idx}`,
          barangId: d.barang_client_id || barangIdToClientId.get(Number(d.barang_id)) || `brg-db-${d.barang_id}`,
          kodeBarang: d.kode_barang_snapshot || '',
          nusp: d.nusp_snapshot || '',
          kodeRekening: d.kode_rekening_snapshot || '',
          namaRekening: d.nama_rekening_snapshot || '',
          namaBarang: d.nama_barang_snapshot || '',
          spesifikasi: d.spesifikasi_snapshot || '',
          satuan: d.satuan_snapshot || '',
          sisaBarang: Number(d.sisa_barang_snapshot ?? 0),
          usulanJumlah: Number(d.jumlah || 0),
          hargaSatuan: Number(d.harga_satuan || 0),
          keperluan: d.keperluan || '',
        })),
      };
    });

    const settingsByKey = new Map<string, any>();
    for (const s of settingRows) {
      if (s.config_key === APP_USER_SECRETS_KEY) continue; // Never expose server credential hashes
      settingsByKey.set(s.config_key, safeJsonParse(s.payload, null));
    }

    const recentLogs = logRows.map((l) => ({
      id: Number(l.id),
      aksi: l.aksi,
      modul: l.modul,
      deskripsi: l.deskripsi,
      actorEmail: l.actor_email ?? null,
      createdAt: l.created_at,
    }));

    return {
      isEmpty: !hasExistingData,
      kategoriList,
      masterBarang: masterBarangList,
      pejabatList,
      penerimaanList,
      transaksiList,
      kopConfig: sanitizeKopConfig(settingsByKey.get('kop_surat')),
      numberingConfig: settingsByKey.get('numbering') || null,
      userList: stripSecretsForBootstrapResponse(settingsByKey.get(APP_USERS_KEY) || null),
      recentLogs,
    };
  } catch (error) {
    throw new Error('Failed to load SIMBA data from SQLite database.', { cause: error });
  }
}

export async function syncFullState(
  payload: SimbaSnapshotPayload,
  actor: SyncActorContext,
  actionLabel = 'SYNC_STATE'
) {
  if (actor.role !== 'admin' && actor.role !== 'operator') {
    throw new ForbiddenError('Akses ditolak: Peran pengguna tidak memiliki hak ubah basis data.');
  }

  const kategoriInput = Array.isArray(payload.kategoriList) ? payload.kategoriList : [];
  const barangInput = Array.isArray(payload.masterBarang) ? payload.masterBarang : [];
  const pejabatInput = Array.isArray(payload.pejabatList) ? payload.pejabatList : [];
  const penerimaanInput = Array.isArray(payload.penerimaanList) ? payload.penerimaanList : [];
  const transaksiInput = Array.isArray(payload.transaksiList) ? payload.transaksiList : [];

  if (
    kategoriInput.length > MAX_COLLECTION_ITEMS ||
    barangInput.length > MAX_COLLECTION_ITEMS ||
    pejabatInput.length > MAX_COLLECTION_ITEMS ||
    penerimaanInput.length > MAX_COLLECTION_ITEMS ||
    transaksiInput.length > MAX_COLLECTION_ITEMS
  ) {
    throw new ValidationError('Payload exceeds maximum allowed record count per request.');
  }

  const isAdmin = actor.role === 'admin';

  try {
    runInImmediateTransaction(actor.email, true, (tx) => {
      // Guard against accidental or unauthorized full-database wipe by non-admin
      if (!isAdmin) {
        const countRow = tx.prepare('SELECT COUNT(*) AS count FROM master_barang').get() as { count: number };
        if ((countRow?.count || 0) > 0 && barangInput.length === 0) {
          throw new ForbiddenError('Operator tidak diizinkan mengosongkan seluruh Master Barang.');
        }
      }

      // Clear transaction & inventory tables in FK-safe order
      tx.exec(`
        DELETE FROM detail_penerimaan;
        DELETE FROM transaksi_penerimaan;
        DELETE FROM detail_penyaluran;
        DELETE FROM transaksi_penyaluran;
        DELETE FROM master_barang;
        DELETE FROM kategori_rekening;
      `);
      if (isAdmin) {
        tx.exec('DELETE FROM pejabat_penandatangan;');
      }

      // 1. Kategori Rekening
      const katCodeToId = new Map<string, number>();
      const katNameToId = new Map<string, number>();
      const seenCodes = new Set<string>();

      const insertKatStmt = tx.prepare(
        `INSERT INTO kategori_rekening (client_id, kode_rekening, nama_kategori, jenis_belanja, prefix_kode, deskripsi)
         VALUES (?, ?, ?, ?, ?, ?)`
      );

      for (let i = 0; i < kategoriInput.length; i++) {
        const k = stripPrototypePollution(kategoriInput[i] || {});
        const kode = String(k.kodeRekening || `5.1.02.99.99.${String(i + 1).padStart(4, '0')}`)
          .trim()
          .slice(0, 50);
        if (seenCodes.has(kode)) continue;
        seenCodes.add(kode);

        const namaKategori = String(k.nama || k.namaRekening || 'Kategori').slice(0, 150);
        const info = insertKatStmt.run(
          k.id ? String(k.id).slice(0, 100) : `kat-${i + 1}`,
          kode,
          namaKategori,
          k.jenisDefault === 'Belanja Modal' ? 'MODAL' : 'BHP',
          k.prefixKode ? String(k.prefixKode).slice(0, 50) : null,
          k.deskripsi ? String(k.deskripsi).slice(0, 500) : null
        );
        const insertedId = Number(info.lastInsertRowid);
        katCodeToId.set(kode, insertedId);
        katNameToId.set(namaKategori.toLowerCase(), insertedId);
      }

      // 2. Master Barang
      const barangClientIdToDbId = new Map<string, number>();
      const insertBarangStmt = tx.prepare(
        `INSERT INTO master_barang (
          client_id, kode_barang, nusp, nama_barang, spesifikasi, satuan,
          harga_satuan, stok_awal, stok_saat_ini, lokasi_gudang,
          kategori_id, kode_rekening, nama_rekening, kategori_label, jenis_aset
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );

      for (let i = 0; i < barangInput.length; i++) {
        const b = stripPrototypePollution(barangInput[i] || {});
        const clientId = b.id ? String(b.id).slice(0, 100) : `brg-${i + 1}`;
        const kodeRek = String(b.kodeRekening || '').trim().slice(0, 50);
        const katId =
          katCodeToId.get(kodeRek) ??
          katNameToId.get(String(b.kategori || b.namaRekening || '').trim().toLowerCase()) ??
          null;

        const harga = safeNonNegNumber(b.hargaSatuan, 0);
        const stokAwal = safeNonNegInt(b.stokAwal, 0);
        const stokSekarang = safeNonNegInt(b.stokSekarang, 0);

        const info = insertBarangStmt.run(
          clientId,
          String(b.kodeBarang || '-').slice(0, 50),
          b.nusp ? String(b.nusp).slice(0, 50) : null,
          String(b.namaBarang || 'Barang').slice(0, 200),
          b.spesifikasi ? String(b.spesifikasi).slice(0, 2000) : null,
          String(b.satuan || 'Buah').slice(0, 30),
          Number(harga.toFixed(2)),
          stokAwal,
          stokSekarang,
          b.lokasiGudang ? String(b.lokasiGudang).slice(0, 100) : null,
          katId,
          kodeRek || null,
          b.namaRekening ? String(b.namaRekening).slice(0, 200) : null,
          b.kategori ? String(b.kategori).slice(0, 150) : null,
          b.jenisBarang === 'Belanja Modal' ? 'MODAL' : 'BHP'
        );
        barangClientIdToDbId.set(clientId, Number(info.lastInsertRowid));
      }

      const ensureBarangDbId = (item: any): number => {
        const cid = String(item.barangId || '').slice(0, 100);
        const found = barangClientIdToDbId.get(cid);
        if (found) return found;

        const fallbackCid = cid || `brg-orphan-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        const info = insertBarangStmt.run(
          fallbackCid,
          String(item.kodeBarang || '-').slice(0, 50),
          item.nusp ? String(item.nusp).slice(0, 50) : null,
          String(item.namaBarang || 'Barang Arsip').slice(0, 200),
          item.spesifikasi ? String(item.spesifikasi).slice(0, 2000) : null,
          String(item.satuan || 'Buah').slice(0, 30),
          Number(safeNonNegNumber(item.hargaSatuan, 0).toFixed(2)),
          0,
          0,
          null,
          null,
          item.kodeRekening ? String(item.kodeRekening).slice(0, 50) : null,
          item.namaRekening ? String(item.namaRekening).slice(0, 200) : null,
          null,
          'BHP'
        );
        const fallbackId = Number(info.lastInsertRowid);
        if (cid) barangClientIdToDbId.set(cid, fallbackId);
        return fallbackId;
      };

      // 3. Pejabat Penandatangan (Admin-only write)
      if (isAdmin) {
        const stempelFromKop = sanitizeImageUrl(payload.kopConfig?.stempelUrl) || null;
        const insertPejabatStmt = tx.prepare(
          `INSERT INTO pejabat_penandatangan (
            client_id, peran, nama_lengkap, nip, pangkat_golongan, jabatan_label,
            unit_kerja, status_jabatan, ttd_png_path, stempel_png_path, aktif
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
        );
        for (let i = 0; i < pejabatInput.length; i++) {
          const p = stripPrototypePollution(pejabatInput[i] || {});
          insertPejabatStmt.run(
            p.id ? String(p.id).slice(0, 100) : `pej-${i + 1}`,
            p.peran ? String(p.peran).slice(0, 40) : mapPeranToDb(p.role, p.jabatan),
            String(p.nama || '-').slice(0, 150),
            p.nip ? String(p.nip).slice(0, 50) : null,
            p.pangkatGolongan ? String(p.pangkatGolongan).slice(0, 100) : null,
            p.jabatan ? String(p.jabatan).slice(0, 150) : null,
            p.unitKerja ? String(p.unitKerja).slice(0, 150) : null,
            p.statusJabatan ? String(p.statusJabatan).slice(0, 20) : 'Definitif',
            sanitizeImageUrl(p.tandaTanganUrl) || null,
            stempelFromKop
          );
        }
      }

      // 4. Transaksi Penerimaan + Detail
      const insertRcvStmt = tx.prepare(
        `INSERT INTO transaksi_penerimaan (
          client_id, no_bukti, tanggal, sumber_dana, penyedia, total_nilai, penerima_id, keterangan
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      );
      const insertRcvDetailStmt = tx.prepare(
        `INSERT INTO detail_penerimaan (
          penerimaan_id, barang_id, barang_client_id, nama_barang_snapshot, kode_barang_snapshot,
          nusp_snapshot, kode_rekening_snapshot, nama_rekening_snapshot, spesifikasi_snapshot,
          satuan_snapshot, jumlah, harga_satuan, subtotal
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );

      for (let i = 0; i < penerimaanInput.length; i++) {
        const r = stripPrototypePollution(penerimaanInput[i] || {});
        const totalNilai = safeNonNegNumber(r.totalNilai, 0);
        const rcvInfo = insertRcvStmt.run(
          r.id ? String(r.id).slice(0, 100) : `rcv-${i + 1}`,
          String(r.noBukti || `BUKTI-${i + 1}`).slice(0, 100),
          String(r.tanggal || new Date().toISOString().slice(0, 10)).slice(0, 20),
          String(r.sumberDana || 'BOS Reguler').slice(0, 80),
          String(r.penyedia || '').slice(0, 150),
          Number(totalNilai.toFixed(2)),
          r.penerimaId ? String(r.penerimaId).slice(0, 100) : null,
          r.keterangan ? String(r.keterangan).slice(0, 2000) : null
        );
        const rcvId = Number(rcvInfo.lastInsertRowid);

        const items = Array.isArray(r.items) ? r.items : [];
        for (const rawItem of items) {
          const it = stripPrototypePollution(rawItem || {});
          const barangDbId = ensureBarangDbId(it);
          const qty = safeNonNegInt(it.jumlahMasuk, 0);
          const harga = safeNonNegNumber(it.hargaSatuan, 0);
          const sub = safeNonNegNumber(it.subtotal ?? qty * harga, qty * harga);

          insertRcvDetailStmt.run(
            rcvId,
            barangDbId,
            it.barangId ? String(it.barangId).slice(0, 100) : null,
            it.namaBarang ? String(it.namaBarang).slice(0, 200) : null,
            it.kodeBarang ? String(it.kodeBarang).slice(0, 50) : null,
            it.nusp ? String(it.nusp).slice(0, 50) : null,
            it.kodeRekening ? String(it.kodeRekening).slice(0, 50) : null,
            it.namaRekening ? String(it.namaRekening).slice(0, 200) : null,
            it.spesifikasi ? String(it.spesifikasi).slice(0, 2000) : null,
            it.satuan ? String(it.satuan).slice(0, 30) : null,
            qty,
            Number(harga.toFixed(2)),
            Number(sub.toFixed(2))
          );
        }
      }

      // 5. Transaksi Penyaluran + Detail
      const insertOutStmt = tx.prepare(
        `INSERT INTO transaksi_penyaluran (
          client_id, nomor_urut, no_spb, no_npb, no_sppb, no_bast, tanggal, unit_pemohon,
          keperluan_umum, pemohon_id, pemohon_nama, pemohon_nip, sarpras_id,
          pengurus_barang_id, kepsek_id, catatan, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      const insertOutDetailStmt = tx.prepare(
        `INSERT INTO detail_penyaluran (
          penyaluran_id, barang_id, barang_client_id, item_client_id, nama_barang_snapshot,
          kode_barang_snapshot, nusp_snapshot, kode_rekening_snapshot, nama_rekening_snapshot,
          spesifikasi_snapshot, satuan_snapshot, sisa_barang_snapshot, jumlah,
          harga_satuan, subtotal, keperluan
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );

      for (let i = 0; i < transaksiInput.length; i++) {
        const t = stripPrototypePollution(transaksiInput[i] || {});
        const outInfo = insertOutStmt.run(
          t.id ? String(t.id).slice(0, 100) : `trx-${i + 1}`,
          Math.max(1, safeNonNegInt(t.nomorUrut, i + 1)),
          String(t.noSPB || `SPB-${i + 1}`).slice(0, 100),
          t.noNPB ? String(t.noNPB).slice(0, 100) : null,
          t.noSPPB ? String(t.noSPPB).slice(0, 100) : null,
          t.noBAST ? String(t.noBAST).slice(0, 100) : null,
          String(t.tanggal || new Date().toISOString().slice(0, 10)).slice(0, 20),
          String(t.unitPemohon || '-').slice(0, 150),
          t.keperluanUmum ? String(t.keperluanUmum).slice(0, 2000) : null,
          t.pemohonId ? String(t.pemohonId).slice(0, 100) : null,
          t.pemohonNama ? String(t.pemohonNama).slice(0, 150) : null,
          t.pemohonNip ? String(t.pemohonNip).slice(0, 50) : null,
          t.sarprasId ? String(t.sarprasId).slice(0, 100) : null,
          t.pengurusBarangId ? String(t.pengurusBarangId).slice(0, 100) : null,
          t.kepsekId ? String(t.kepsekId).slice(0, 100) : null,
          t.catatan ? String(t.catatan).slice(0, 2000) : null,
          t.status ? String(t.status).slice(0, 30) : 'disalurkan'
        );
        const outId = Number(outInfo.lastInsertRowid);

        const items = Array.isArray(t.items) ? t.items : [];
        for (const rawItem of items) {
          const it = stripPrototypePollution(rawItem || {});
          const barangDbId = ensureBarangDbId(it);
          const qty = safeNonNegInt(it.usulanJumlah, 0);
          const harga = safeNonNegNumber(it.hargaSatuan, 0);
          const sub = qty * harga;

          insertOutDetailStmt.run(
            outId,
            barangDbId,
            it.barangId ? String(it.barangId).slice(0, 100) : null,
            it.id ? String(it.id).slice(0, 100) : null,
            it.namaBarang ? String(it.namaBarang).slice(0, 200) : null,
            it.kodeBarang ? String(it.kodeBarang).slice(0, 50) : null,
            it.nusp ? String(it.nusp).slice(0, 50) : null,
            it.kodeRekening ? String(it.kodeRekening).slice(0, 50) : null,
            it.namaRekening ? String(it.namaRekening).slice(0, 200) : null,
            it.spesifikasi ? String(it.spesifikasi).slice(0, 2000) : null,
            it.satuan ? String(it.satuan).slice(0, 30) : null,
            safeNonNegInt(it.sisaBarang, 0),
            qty,
            Number(harga.toFixed(2)),
            Number(sub.toFixed(2)),
            it.keperluan ? String(it.keperluan).slice(0, 2000) : null
          );
        }
      }

      // 6. Pengaturan Instansi (Admin-only for settings & app_users; plaintext secrets stripped)
      if (isAdmin) {
        const upsertSettingStmt = tx.prepare(
          `INSERT INTO pengaturan_instansi (config_key, payload, updated_at)
           VALUES (?, ?, datetime('now'))
           ON CONFLICT(config_key) DO UPDATE SET payload = excluded.payload, updated_at = datetime('now')`
        );

        const cleanKop = sanitizeKopConfig(payload.kopConfig);
        if (cleanKop) {
          upsertSettingStmt.run('kop_surat', JSON.stringify(cleanKop));
        }
        if (payload.numberingConfig && typeof payload.numberingConfig === 'object') {
          upsertSettingStmt.run('numbering', JSON.stringify(stripPrototypePollution(payload.numberingConfig)));
        }
        if (Array.isArray(payload.userList)) {
          upsertSettingStmt.run(APP_USERS_KEY, JSON.stringify(sanitizeClientUsersList(payload.userList)));
        }
      }

      // 7. Log Aktivitas
      tx.prepare(
        'INSERT INTO log_aktivitas (aksi, modul, deskripsi, actor_email) VALUES (?, ?, ?, ?)'
      ).run(
        String(actionLabel || 'SYNC_STATE').slice(0, 100),
        'SIMBA_SYNC',
        `Sinkronisasi data (${actor.role}): ${barangInput.length} barang, ${penerimaanInput.length} penerimaan, ${transaksiInput.length} penyaluran.`,
        actor.email.slice(0, 150)
      );
    });

    return { ok: true };
  } catch (error) {
    if (error instanceof ForbiddenError || error instanceof ValidationError) {
      throw error;
    }
    throw new Error('Failed to synchronize SIMBA dataset to SQLite database.', { cause: error });
  }
}

export async function recordActivityLog(aksi: string, modul: string, deskripsi: string, actorEmail?: string) {
  try {
    const db = getSqliteDb();
    const info = db
      .prepare('INSERT INTO log_aktivitas (aksi, modul, deskripsi, actor_email) VALUES (?, ?, ?, ?)')
      .run(
        aksi.slice(0, 100),
        modul.slice(0, 50),
        deskripsi.slice(0, 4000),
        actorEmail ? actorEmail.slice(0, 150) : null
      );
    const created = db
      .prepare('SELECT * FROM log_aktivitas WHERE id = ? LIMIT 1')
      .get(Number(info.lastInsertRowid)) as any;
    return created
      ? {
          id: Number(created.id),
          aksi: created.aksi,
          modul: created.modul,
          deskripsi: created.deskripsi,
          actorEmail: created.actor_email ?? null,
          createdAt: created.created_at,
        }
      : null;
  } catch (error) {
    throw new Error('Failed to write activity log.', { cause: error });
  }
}

export async function getSettingByKey(key: string) {
  try {
    const db = getSqliteDb();
    const row = db
      .prepare('SELECT payload FROM pengaturan_instansi WHERE config_key = ? LIMIT 1')
      .get(key) as { payload: string } | undefined;
    return row ? safeJsonParse(row.payload, null) : null;
  } catch (error) {
    throw new Error('Failed to load configuration setting.', { cause: error });
  }
}

async function getStoredAppUsers(): Promise<any[]> {
  const existing = await getSettingByKey(APP_USERS_KEY);
  if (Array.isArray(existing) && existing.length > 0) {
    return existing;
  }
  return DEFAULT_USERS.map((u) => ({ ...u }));
}

async function getStoredUserSecretsMap(): Promise<Record<string, string>> {
  const existing = await getSettingByKey(APP_USER_SECRETS_KEY);
  if (existing && typeof existing === 'object' && !Array.isArray(existing)) {
    return existing as Record<string, string>;
  }
  return {};
}

export async function getLocalAuthSetupStatus() {
  const [usersList, secretsMap] = await Promise.all([
    getStoredAppUsers(),
    getStoredUserSecretsMap(),
  ]);
  const adminUsers = usersList.filter((u) => u.role === 'admin');
  const hasConfiguredLocalAdmin = adminUsers.some(
    (u) => Boolean(secretsMap[u.id]) || Boolean(u.passwordHash)
  );
  const hasEnvPasscode = Boolean((process.env.SIMBA_ADMIN_PASSCODE || '').trim());
  return { hasConfiguredLocalAdmin, hasEnvPasscode };
}

export async function verifyLocalLoginOnServer(identifier: string, secret: string) {
  const cleanId = identifier.trim().toLowerCase();
  const cleanDigits = identifier.replace(/\s+/g, '');
  const cleanSecret = secret.trim();

  const [usersList, secretsMap] = await Promise.all([
    getStoredAppUsers(),
    getStoredUserSecretsMap(),
  ]);

  const matched = usersList.find((u) => {
    const mUser = String(u.username || '').toLowerCase() === cleanId;
    const mEmail = u.email ? String(u.email).toLowerCase() === cleanId : false;
    const mNip = u.nip ? String(u.nip).replace(/\s+/g, '') === cleanDigits : false;
    return mUser || mEmail || mNip;
  });

  if (!matched) {
    return { authenticated: false as const, needsSetup: false as const };
  }

  const serverHash = secretsMap[matched.id];
  const hasEnvPass = matched.role === 'admin' && verifyEnvPasscode(cleanSecret);
  if (!serverHash && !hasEnvPass) {
    return {
      authenticated: false as const,
      needsSetup: true as const,
      user: stripSecretsForBootstrapResponse([matched])[0],
    };
  }

  const valid = hasEnvPass || verifyServerCredential(cleanSecret, serverHash);
  if (!valid) {
    return { authenticated: false as const, needsSetup: false as const };
  }

  return {
    authenticated: true as const,
    needsSetup: false as const,
    user: stripSecretsForBootstrapResponse([matched])[0],
  };
}

export async function setupFirstRunLocalCredential(identifier: string, newSecret: string) {
  const cleanId = identifier.trim().toLowerCase();
  const cleanDigits = identifier.replace(/\s+/g, '');

  return runInImmediateTransaction(cleanId || 'first-run-setup', false, (tx) => {
    const usersRow = tx
      .prepare('SELECT payload FROM pengaturan_instansi WHERE config_key = ? LIMIT 1')
      .get(APP_USERS_KEY) as { payload: string } | undefined;
    const secretsRow = tx
      .prepare('SELECT payload FROM pengaturan_instansi WHERE config_key = ? LIMIT 1')
      .get(APP_USER_SECRETS_KEY) as { payload: string } | undefined;

    const parsedUsers = usersRow ? safeJsonParse<any[]>(usersRow.payload, []) : [];
    const usersList: any[] =
      Array.isArray(parsedUsers) && parsedUsers.length > 0
        ? parsedUsers
        : DEFAULT_USERS.map((u) => ({ ...u }));

    const parsedSecrets = secretsRow ? safeJsonParse<Record<string, string>>(secretsRow.payload, {}) : {};
    const secretsMap: Record<string, string> =
      parsedSecrets && typeof parsedSecrets === 'object' && !Array.isArray(parsedSecrets)
        ? { ...parsedSecrets }
        : {};

    const idx = usersList.findIndex((u) => {
      const mUser = String(u.username || '').toLowerCase() === cleanId;
      const mEmail = u.email ? String(u.email).toLowerCase() === cleanId : false;
      const mNip = u.nip ? String(u.nip).replace(/\s+/g, '') === cleanDigits : false;
      return mUser || mEmail || mNip;
    });

    if (idx === -1) {
      throw new ValidationError('Akun pengguna tidak ditemukan.');
    }

    const target = usersList[idx];
    if (secretsMap[target.id]) {
      throw new ForbiddenError('Akun ini sudah memiliki kredensial aktif. Hubungi Administrator untuk reset.');
    }

    secretsMap[target.id] = hashServerCredential(newSecret);
    usersList[idx] = {
      ...target,
      requiresPasswordSetup: false,
    };

    const sanitizedUsers = sanitizeClientUsersList(usersList);

    const upsertStmt = tx.prepare(
      `INSERT INTO pengaturan_instansi (config_key, payload, updated_at)
       VALUES (?, ?, datetime('now'))
       ON CONFLICT(config_key) DO UPDATE SET payload = excluded.payload, updated_at = datetime('now')`
    );
    upsertStmt.run(APP_USERS_KEY, JSON.stringify(sanitizedUsers));
    upsertStmt.run(APP_USER_SECRETS_KEY, JSON.stringify(secretsMap));

    return stripSecretsForBootstrapResponse([sanitizedUsers[idx]])[0];
  });
}

export async function verifyAdminCredentialOnServer(
  actor: { uid: string; email?: string; role: string },
  candidate: string
): Promise<{ valid: boolean; hasConfiguredCredential: boolean }> {
  if (actor.role !== 'admin') {
    throw new ForbiddenError('Hanya Administrator yang berwenang melakukan verifikasi ini.');
  }

  if (verifyEnvPasscode(candidate)) {
    return { valid: true, hasConfiguredCredential: true };
  }

  const [usersList, secretsMap] = await Promise.all([
    getStoredAppUsers(),
    getStoredUserSecretsMap(),
  ]);

  const localId = actor.uid.startsWith('local:') ? actor.uid.slice(6) : '';
  const adminUsers = usersList.filter((u) => u.role === 'admin');
  const matchingSecretUser =
    adminUsers.find((u) => u.id === localId) ||
    adminUsers.find(
      (u) => actor.email && u.email && String(u.email).toLowerCase() === actor.email.toLowerCase()
    ) ||
    adminUsers.find((u) => Boolean(secretsMap[u.id]));

  const storedHash = matchingSecretUser ? secretsMap[matchingSecretUser.id] : undefined;
  const hasEnvPass = Boolean((process.env.SIMBA_ADMIN_PASSCODE || '').trim());

  if (!storedHash && !hasEnvPass) {
    return { valid: false, hasConfiguredCredential: false };
  }

  return {
    valid: verifyServerCredential(candidate, storedHash),
    hasConfiguredCredential: true,
  };
}

export interface StoredProcPenerimaanInput {
  id?: string;
  noBukti: string;
  tanggal: string;
  sumberDana?: string;
  penyedia?: string;
  penerimaId?: string;
  keterangan?: string;
  items: Array<{
    barangId?: string;
    barangDbId?: number;
    jumlahMasuk: number;
    hargaSatuan: number;
  }>;
}

export async function executePenerimaanViaStoredProcedure(
  input: StoredProcPenerimaanInput,
  actor: SyncActorContext
): Promise<{ penerimaanId: number }> {
  if (actor.role !== 'admin' && actor.role !== 'operator') {
    throw new ForbiddenError('Akses ditolak: Peran pengguna tidak memiliki hak transaksi penerimaan.');
  }
  const cleanInput = stripPrototypePollution(input || ({} as StoredProcPenerimaanInput)) as StoredProcPenerimaanInput;
  if (!cleanInput.noBukti || !Array.isArray(cleanInput.items) || cleanInput.items.length === 0) {
    throw new ValidationError('Nomor bukti dan daftar item penerimaan wajib diisi.');
  }
  if (cleanInput.items.length > MAX_COLLECTION_ITEMS) {
    throw new ValidationError('Jumlah item penerimaan melebihi batas maksimum.');
  }

  const normalizedItems = cleanInput.items.map((it) => {
    const qty = safeNonNegInt(it.jumlahMasuk, 0);
    const harga = safeNonNegNumber(it.hargaSatuan, 0);
    if (qty <= 0) {
      throw new ValidationError('Jumlah barang masuk harus lebih dari 0.');
    }
    return {
      barang_id: typeof it.barangDbId === 'number' && Number.isInteger(it.barangDbId) ? it.barangDbId : null,
      barang_client_id: it.barangId ? String(it.barangId).slice(0, 100) : null,
      jumlah: qty,
      harga_satuan: harga,
    };
  });

  try {
    const penerimaanId = runInImmediateTransaction(actor.email, true, (tx) => {
      const noBukti = String(cleanInput.noBukti).trim().slice(0, 100);
      const tanggal = String(cleanInput.tanggal || new Date().toISOString().slice(0, 10)).slice(0, 20);
      const sumberDana = String(cleanInput.sumberDana || 'BOS Reguler').slice(0, 80);
      const penyedia = String(cleanInput.penyedia || '').slice(0, 150);
      const penerimaId = cleanInput.penerimaId ? String(cleanInput.penerimaId).slice(0, 100) : null;
      const keterangan = cleanInput.keterangan ? String(cleanInput.keterangan).slice(0, 2000) : null;
      const clientId = cleanInput.id
        ? String(cleanInput.id).slice(0, 100)
        : `rcv-tx-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

      const rcvInfo = tx
        .prepare(
          `INSERT INTO transaksi_penerimaan (
            client_id, no_bukti, tanggal, sumber_dana, penyedia, total_nilai, penerima_id, keterangan
          ) VALUES (?, ?, ?, ?, ?, 0, ?, ?)`
        )
        .run(clientId, noBukti, tanggal, sumberDana, penyedia, penerimaId, keterangan);

      const createdId = Number(rcvInfo.lastInsertRowid);
      let totalNilai = 0;

      const findByIdStmt = tx.prepare('SELECT * FROM master_barang WHERE id = ? LIMIT 1');
      const findByClientIdStmt = tx.prepare('SELECT * FROM master_barang WHERE client_id = ? LIMIT 1');
      const insertDetailStmt = tx.prepare(
        `INSERT INTO detail_penerimaan (
          penerimaan_id, barang_id, barang_client_id, nama_barang_snapshot, kode_barang_snapshot,
          nusp_snapshot, kode_rekening_snapshot, nama_rekening_snapshot, spesifikasi_snapshot,
          satuan_snapshot, jumlah, harga_satuan, subtotal
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      const updateStockStmt = tx.prepare(
        `UPDATE master_barang
         SET stok_saat_ini = stok_saat_ini + ?,
             harga_satuan = CASE WHEN ? > 0 THEN ? ELSE harga_satuan END,
             updated_at = datetime('now')
         WHERE id = ?`
      );

      for (let idx = 0; idx < normalizedItems.length; idx++) {
        const it = normalizedItems[idx];
        const barang =
          (it.barang_id !== null ? (findByIdStmt.get(it.barang_id) as any) : undefined) ||
          (it.barang_client_id ? (findByClientIdStmt.get(it.barang_client_id) as any) : undefined);

        if (!barang) {
          throw new ValidationError(`DATA TIDAK DITEMUKAN: Barang pada item penerimaan ke-${idx + 1} tidak valid.`);
        }

        const harga = Number(it.harga_satuan.toFixed(2));
        const subtotal = Number((it.jumlah * harga).toFixed(2));
        totalNilai = Number((totalNilai + subtotal).toFixed(2));

        insertDetailStmt.run(
          createdId,
          Number(barang.id),
          barang.client_id || it.barang_client_id || null,
          barang.nama_barang,
          barang.kode_barang,
          barang.nusp || null,
          barang.kode_rekening || null,
          barang.nama_rekening || null,
          barang.spesifikasi || null,
          barang.satuan,
          it.jumlah,
          harga,
          subtotal
        );

        updateStockStmt.run(it.jumlah, harga, harga, Number(barang.id));
      }

      tx.prepare('UPDATE transaksi_penerimaan SET total_nilai = ? WHERE id = ?').run(totalNilai, createdId);

      tx.prepare(
        'INSERT INTO log_aktivitas (aksi, modul, deskripsi, actor_email) VALUES (?, ?, ?, ?)'
      ).run(
        'SP_PENERIMAAN_BARANG',
        'TRANSACTION_ENGINE',
        `Penerimaan resmi ${noBukti} (${normalizedItems.length} item, total Rp ${totalNilai.toLocaleString('id-ID')}) berhasil diproses atomik.`,
        actor.email.slice(0, 150)
      );

      return createdId;
    });

    return { penerimaanId };
  } catch (err: any) {
    if (err instanceof ForbiddenError || err instanceof ValidationError) {
      throw err;
    }
    const msg = typeof err?.message === 'string' ? err.message : '';
    if (msg.includes('VALIDASI GAGAL') || msg.includes('DATA TIDAK DITEMUKAN')) {
      throw new ValidationError(msg);
    }
    throw new Error('Gagal memproses transaksi penerimaan atomik pada SQLite.', { cause: err });
  }
}

export interface StoredProcPenyaluranInput {
  id?: string;
  nomorUrut?: number;
  noSPB: string;
  noNPB?: string;
  noSPPB?: string;
  noBAST?: string;
  tanggal: string;
  unitPemohon: string;
  keperluanUmum?: string;
  pemohonId?: string;
  pemohonNama?: string;
  pemohonNip?: string;
  sarprasId?: string;
  pengurusBarangId?: string;
  kepsekId?: string;
  catatan?: string;
  items: Array<{
    id?: string;
    barangId?: string;
    barangDbId?: number;
    usulanJumlah: number;
    hargaSatuan?: number;
    keperluan?: string;
  }>;
}

export async function executePenyaluranViaStoredProcedure(
  input: StoredProcPenyaluranInput,
  actor: SyncActorContext
): Promise<{ penyaluranId: number }> {
  if (actor.role !== 'admin' && actor.role !== 'operator') {
    throw new ForbiddenError('Akses ditolak: Peran pengguna tidak memiliki hak transaksi penyaluran.');
  }
  const cleanInput = stripPrototypePollution(input || ({} as StoredProcPenyaluranInput)) as StoredProcPenyaluranInput;
  if (!cleanInput.noSPB || !cleanInput.unitPemohon || !Array.isArray(cleanInput.items) || cleanInput.items.length === 0) {
    throw new ValidationError('Nomor SPB, unit pemohon, dan daftar item penyaluran wajib diisi.');
  }
  if (cleanInput.items.length > MAX_COLLECTION_ITEMS) {
    throw new ValidationError('Jumlah item penyaluran melebihi batas maksimum.');
  }

  const normalizedItems = cleanInput.items.map((it) => {
    const qty = safeNonNegInt(it.usulanJumlah, 0);
    const harga = safeNonNegNumber(it.hargaSatuan, 0);
    if (qty <= 0) {
      throw new ValidationError('Jumlah penyaluran barang harus lebih dari 0.');
    }
    return {
      id: it.id ? String(it.id).slice(0, 100) : null,
      barang_id: typeof it.barangDbId === 'number' && Number.isInteger(it.barangDbId) ? it.barangDbId : null,
      barang_client_id: it.barangId ? String(it.barangId).slice(0, 100) : null,
      jumlah: qty,
      harga_satuan: harga,
      keperluan: it.keperluan ? String(it.keperluan).slice(0, 2000) : null,
    };
  });

  try {
    const penyaluranId = runInImmediateTransaction(actor.email, true, (tx) => {
      const noSPB = String(cleanInput.noSPB).trim().slice(0, 100);
      const unitPemohon = String(cleanInput.unitPemohon).trim().slice(0, 150);
      const tanggal = String(cleanInput.tanggal || new Date().toISOString().slice(0, 10)).slice(0, 20);
      const clientId = cleanInput.id
        ? String(cleanInput.id).slice(0, 100)
        : `trx-tx-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

      const outInfo = tx
        .prepare(
          `INSERT INTO transaksi_penyaluran (
            client_id, nomor_urut, no_spb, no_npb, no_sppb, no_bast, tanggal,
            unit_pemohon, keperluan_umum, pemohon_id, pemohon_nama, pemohon_nip,
            sarpras_id, pengurus_barang_id, kepsek_id, catatan, status
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'disalurkan')`
        )
        .run(
          clientId,
          Math.max(1, safeNonNegInt(cleanInput.nomorUrut, 1)),
          noSPB,
          cleanInput.noNPB ? String(cleanInput.noNPB).slice(0, 100) : null,
          cleanInput.noSPPB ? String(cleanInput.noSPPB).slice(0, 100) : null,
          cleanInput.noBAST ? String(cleanInput.noBAST).slice(0, 100) : null,
          tanggal,
          unitPemohon,
          cleanInput.keperluanUmum ? String(cleanInput.keperluanUmum).slice(0, 2000) : null,
          cleanInput.pemohonId ? String(cleanInput.pemohonId).slice(0, 100) : null,
          cleanInput.pemohonNama ? String(cleanInput.pemohonNama).slice(0, 150) : null,
          cleanInput.pemohonNip ? String(cleanInput.pemohonNip).slice(0, 50) : null,
          cleanInput.sarprasId ? String(cleanInput.sarprasId).slice(0, 100) : null,
          cleanInput.pengurusBarangId ? String(cleanInput.pengurusBarangId).slice(0, 100) : null,
          cleanInput.kepsekId ? String(cleanInput.kepsekId).slice(0, 100) : null,
          cleanInput.catatan ? String(cleanInput.catatan).slice(0, 2000) : null
        );

      const createdId = Number(outInfo.lastInsertRowid);

      const findByIdStmt = tx.prepare('SELECT * FROM master_barang WHERE id = ? LIMIT 1');
      const findByClientIdStmt = tx.prepare('SELECT * FROM master_barang WHERE client_id = ? LIMIT 1');
      const insertDetailStmt = tx.prepare(
        `INSERT INTO detail_penyaluran (
          penyaluran_id, barang_id, barang_client_id, item_client_id, nama_barang_snapshot,
          kode_barang_snapshot, nusp_snapshot, kode_rekening_snapshot, nama_rekening_snapshot,
          spesifikasi_snapshot, satuan_snapshot, sisa_barang_snapshot, jumlah,
          harga_satuan, subtotal, keperluan
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      const deductStockStmt = tx.prepare(
        `UPDATE master_barang
         SET stok_saat_ini = stok_saat_ini - ?, updated_at = datetime('now')
         WHERE id = ?`
      );

      for (let idx = 0; idx < normalizedItems.length; idx++) {
        const it = normalizedItems[idx];
        const barang =
          (it.barang_id !== null ? (findByIdStmt.get(it.barang_id) as any) : undefined) ||
          (it.barang_client_id ? (findByClientIdStmt.get(it.barang_client_id) as any) : undefined);

        if (!barang) {
          throw new ValidationError(`DATA TIDAK DITEMUKAN: Barang pada item penyaluran ke-${idx + 1} tidak valid.`);
        }

        const available = Number(barang.stok_saat_ini || 0);
        if (available < it.jumlah) {
          throw new ValidationError(
            `STOK TIDAK MENCUKUPI: Barang "${barang.nama_barang}" tersedia ${available} ${barang.satuan} (diminta ${it.jumlah}).`
          );
        }

        const harga = it.harga_satuan > 0 ? Number(it.harga_satuan.toFixed(2)) : Number(barang.harga_satuan || 0);
        const subtotal = Number((it.jumlah * harga).toFixed(2));

        insertDetailStmt.run(
          createdId,
          Number(barang.id),
          barang.client_id || it.barang_client_id || null,
          it.id,
          barang.nama_barang,
          barang.kode_barang,
          barang.nusp || null,
          barang.kode_rekening || null,
          barang.nama_rekening || null,
          barang.spesifikasi || null,
          barang.satuan,
          available,
          it.jumlah,
          harga,
          subtotal,
          it.keperluan
        );

        deductStockStmt.run(it.jumlah, Number(barang.id));
      }

      tx.prepare(
        'INSERT INTO log_aktivitas (aksi, modul, deskripsi, actor_email) VALUES (?, ?, ?, ?)'
      ).run(
        'SP_PENYALURAN_BARANG',
        'TRANSACTION_ENGINE',
        `Penyaluran resmi ${noSPB} untuk ${unitPemohon} (${normalizedItems.length} item) berhasil diproses atomik.`,
        actor.email.slice(0, 150)
      );

      return createdId;
    });

    return { penyaluranId };
  } catch (err: any) {
    if (err instanceof ForbiddenError || err instanceof ValidationError) {
      throw err;
    }
    const msg = typeof err?.message === 'string' ? err.message : '';
    if (
      msg.includes('VALIDASI GAGAL') ||
      msg.includes('DATA TIDAK DITEMUKAN') ||
      msg.includes('STOK TIDAK MENCUKUPI')
    ) {
      throw new ValidationError(msg);
    }
    throw new Error('Gagal memproses transaksi penyaluran atomik pada SQLite.', { cause: err });
  }
}

export async function getDbAuditLogs(limit = 100) {
  const safeLimit = Math.min(Math.max(1, Math.round(limit)), 500);
  try {
    const db = getSqliteDb();
    const rows = db
      .prepare('SELECT * FROM db_audit_logs ORDER BY id DESC LIMIT ?')
      .all(safeLimit) as any[];

    return rows.map((row) => {
      const oldData = safeJsonParse<Record<string, any> | null>(row.old_data, null);
      const newData = safeJsonParse<Record<string, any> | null>(row.new_data, null);
      let changedFields = safeJsonParse<string[] | null>(row.changed_fields, null);

      if (!changedFields && row.operation === 'UPDATE' && oldData && newData) {
        const keys = new Set([...Object.keys(oldData), ...Object.keys(newData)]);
        changedFields = Array.from(keys).filter((k) => oldData[k] !== newData[k]);
      }

      return {
        id: Number(row.id),
        tableName: row.table_name,
        operation: row.operation as 'INSERT' | 'UPDATE' | 'DELETE',
        recordPk: row.record_pk ?? null,
        oldData,
        newData,
        changedFields,
        dbUser: row.db_user || 'sqlite',
        appActor: row.app_actor ?? null,
        clientAddr: row.client_addr ?? 'local',
        executedAt: row.executed_at,
      };
    });
  } catch (error) {
    throw new Error('Failed to fetch SQLite database audit logs.', { cause: error });
  }
}
