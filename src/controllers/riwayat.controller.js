const pool = require('../config/db');
const { GOLONGAN_DARAH, kosong, bilanganValid, tanggalValid, hariIni } = require('../utils/validasi');

const STATUS_HASIL = ['berhasil', 'gagal', 'tidak_layak'];
const JEDA_HARI = 60;

const KOLOM_RIWAYAT = `r.id_riwayat AS id, r.id_pendonor, r.id_admin, r.id_jadwal, r.id_permintaan,
  r.golongan_darah, r.jumlah_kantong, r.tanggal_donor, r.status_hasil, d.nama_lengkap AS nama_pendonor`;

const DARI_RIWAYAT = 'FROM riwayat_donor r JOIN pendonor d ON d.id_pendonor = r.id_pendonor';

// Pelanggaran aturan bisnis yang dibalas dengan status dan pesan tertentu
class GagalAturan extends Error {
  constructor(status, pesan) {
    super(pesan);
    this.status = status;
  }
}

// true jika nilai berupa id bilangan bulat 1 atau lebih
function idValid(nilai) {
  return bilanganValid(nilai) && Number(nilai) >= 1;
}

// Mengambil satu riwayat beserta nama pendonor
async function ambilRiwayat(id) {
  const [rows] = await pool.query(`SELECT ${KOLOM_RIWAYAT} ${DARI_RIWAYAT} WHERE r.id_riwayat = ?`, [id]);
  return rows[0] || null;
}

// Admin boleh semua, Pendonor hanya riwayat miliknya
function bolehAkses(pengguna, riwayat) {
  return pengguna.peran === 'admin' ||
    (pengguna.peran === 'pendonor' && Number(riwayat.id_pendonor) === Number(pengguna.id));
}

// Merapikan isian riwayat; hasil gagal/tidak_layak selalu 0 kantong
function ambilIsian(body) {
  const { id_pendonor, id_jadwal, id_permintaan, golongan_darah, jumlah_kantong, tanggal_donor, status_hasil } = body || {};
  const status = kosong(status_hasil) ? '' : String(status_hasil).trim().toLowerCase();
  return {
    idPendonor: id_pendonor,
    idJadwal: kosong(id_jadwal) ? null : id_jadwal,
    idPermintaan: kosong(id_permintaan) ? null : id_permintaan,
    golongan: kosong(golongan_darah) ? '' : String(golongan_darah).trim().toUpperCase(),
    status,
    jumlah: status === 'berhasil' ? jumlah_kantong : 0,
    tanggal: kosong(tanggal_donor) ? '' : String(tanggal_donor).trim(),
  };
}

// Memeriksa isian riwayat; melempar GagalAturan 400 jika tidak valid
function periksaIsian(isian) {
  let pesan = null;
  if (!STATUS_HASIL.includes(isian.status)) pesan = 'Status hasil harus berhasil, gagal, atau tidak_layak';
  else if (!GOLONGAN_DARAH.includes(isian.golongan)) pesan = 'Golongan darah harus A, B, AB, atau O';
  else if (isian.status === 'berhasil' && (!bilanganValid(isian.jumlah) || Number(isian.jumlah) < 1)) {
    pesan = 'Jumlah kantong minimal 1 untuk donor berhasil';
  } else if (!tanggalValid(isian.tanggal) || isian.tanggal > hariIni()) {
    pesan = 'Tanggal donor harus berformat YYYY-MM-DD dan tidak melewati hari ini';
  } else if (isian.idJadwal !== null && !idValid(isian.idJadwal)) pesan = 'Id jadwal tidak valid';
  else if (isian.idPermintaan !== null && !idValid(isian.idPermintaan)) pesan = 'Id permintaan tidak valid';
  if (pesan) throw new GagalAturan(400, pesan);
}

// Mengunci baris pendonor selama transaksi
async function kunciPendonor(conn, idPendonor) {
  const [rows] = await conn.query(
    'SELECT id_pendonor, golongan_darah, status_verifikasi FROM pendonor WHERE id_pendonor = ? FOR UPDATE',
    [idPendonor]
  );
  if (!rows[0]) throw new GagalAturan(404, 'Data pendonor tidak ditemukan');
  return rows[0];
}

// Jeda 60 hari terhadap donor berhasil lain milik pendonor yang sama
async function cekJeda(conn, idPendonor, tanggal, kecualiId) {
  const [rows] = await conn.query(
    `SELECT tanggal_donor FROM riwayat_donor
      WHERE id_pendonor = ? AND status_hasil = 'berhasil' AND id_riwayat <> ?
        AND ABS(DATEDIFF(tanggal_donor, ?)) < ?
      ORDER BY tanggal_donor DESC LIMIT 1`,
    [idPendonor, kecualiId, tanggal, JEDA_HARI]
  );
  if (rows[0]) {
    throw new GagalAturan(409,
      `Pendonor masih dalam masa jeda ${JEDA_HARI} hari dari donor tanggal ${rows[0].tanggal_donor}`);
  }
}

// Selisih stok per golongan: efek riwayat lama dibatalkan, efek riwayat baru diterapkan
function selisihStok(lama, baru) {
  const perubahan = {};
  if (lama && lama.status_hasil === 'berhasil') {
    perubahan[lama.golongan_darah] = -Number(lama.jumlah_kantong);
  }
  if (baru && baru.status === 'berhasil') {
    perubahan[baru.golongan] = (perubahan[baru.golongan] || 0) + Number(baru.jumlah);
  }
  return perubahan;
}

// Menerapkan selisih stok; stok harus sudah ada dan tidak boleh minus
async function ubahStok(conn, perubahan) {
  for (const [golongan, selisih] of Object.entries(perubahan)) {
    if (selisih === 0) continue;
    const [rows] = await conn.query(
      'SELECT id_stok, jumlah_kantong FROM stok_darah WHERE golongan_darah = ? FOR UPDATE',
      [golongan]
    );
    if (!rows[0]) throw new GagalAturan(409, `Data stok golongan darah ${golongan} belum tersedia`);
    const stokBaru = rows[0].jumlah_kantong + selisih;
    if (stokBaru < 0) {
      throw new GagalAturan(409, `Stok golongan darah ${golongan} tidak mencukupi, stok tidak boleh minus`);
    }
    await conn.query(
      'UPDATE stok_darah SET jumlah_kantong = ?, terakhir_diperbarui = NOW() WHERE id_stok = ?',
      [stokBaru, rows[0].id_stok]
    );
  }
}

// Menyelaraskan golongan pendonor dan menghitung ulang tanggal donor terakhir
async function perbaruiPendonor(conn, idPendonor, golongan) {
  if (golongan) {
    await conn.query('UPDATE pendonor SET golongan_darah = ? WHERE id_pendonor = ?', [golongan, idPendonor]);
  }
  await conn.query(
    `UPDATE pendonor SET tanggal_donor_terakhir = (
        SELECT MAX(tanggal_donor) FROM riwayat_donor WHERE id_pendonor = ? AND status_hasil = 'berhasil'
      ) WHERE id_pendonor = ?`,
    [idPendonor, idPendonor]
  );
}

// Menjalankan langkah dalam satu transaksi lalu mengirim respons {status, body}
async function dalamTransaksi(res, next, langkah) {
  let conn;
  try {
    conn = await pool.getConnection();
    await conn.beginTransaction();
    const hasil = await langkah(conn);
    await conn.commit();
    res.status(hasil.status).json(hasil.body);
  } catch (err) {
    if (conn) await conn.rollback().catch(() => {});
    if (err instanceof GagalAturan) return res.status(err.status).json({ pesan: err.message });
    if (err.code === 'ER_NO_REFERENCED_ROW_2') {
      return res.status(400).json({ pesan: 'Jadwal atau permintaan terkait tidak ditemukan' });
    }
    next(err);
  } finally {
    if (conn) conn.release();
  }
}

// GET /api/riwayat?cari=&status=  (UC-07, UC-17): Admin semua, Pendonor miliknya
async function daftarRiwayat(req, res, next) {
  try {
    const kondisi = [];
    const nilai = [];
    if (req.pengguna.peran === 'pendonor') {
      kondisi.push('r.id_pendonor = ?');
      nilai.push(req.pengguna.id);
    }
    if (!kosong(req.query.cari)) {
      const kata = `%${String(req.query.cari).trim()}%`;
      kondisi.push('(d.nama_lengkap LIKE ? OR r.golongan_darah LIKE ? OR r.tanggal_donor LIKE ?)');
      nilai.push(kata, kata, kata);
    }
    if (!kosong(req.query.status)) {
      kondisi.push('r.status_hasil = ?');
      nilai.push(String(req.query.status).trim().toLowerCase());
    }
    const where = kondisi.length ? `WHERE ${kondisi.join(' AND ')}` : '';
    const [rows] = await pool.query(
      `SELECT ${KOLOM_RIWAYAT} ${DARI_RIWAYAT} ${where} ORDER BY r.tanggal_donor DESC, r.id_riwayat DESC`,
      nilai
    );
    res.json({ pesan: 'Berhasil', data: rows });
  } catch (err) {
    next(err);
  }
}

// GET /api/riwayat/:id
async function detailRiwayat(req, res, next) {
  try {
    const riwayat = await ambilRiwayat(req.params.id);
    if (!riwayat) return res.status(404).json({ pesan: 'Data riwayat donor tidak ditemukan' });
    if (!bolehAkses(req.pengguna, riwayat)) {
      return res.status(403).json({ pesan: 'Anda tidak berhak mengakses riwayat ini' });
    }
    res.json({ pesan: 'Berhasil', data: riwayat });
  } catch (err) {
    next(err);
  }
}

// POST /api/riwayat  (UC-17): hanya pendonor terverifikasi; berhasil menambah stok dalam satu transaksi
async function buatRiwayat(req, res, next) {
  const isian = ambilIsian(req.body);
  if (!idValid(isian.idPendonor)) return res.status(400).json({ pesan: 'Pendonor wajib dipilih' });
  return dalamTransaksi(res, next, async (conn) => {
    const pendonor = await kunciPendonor(conn, isian.idPendonor);
    if (pendonor.status_verifikasi !== 'terverifikasi') {
      throw new GagalAturan(409, 'Hanya pendonor terverifikasi yang dapat dicatat riwayat donornya');
    }
    if (!isian.golongan) isian.golongan = pendonor.golongan_darah;
    periksaIsian(isian);
    if (isian.status === 'berhasil') {
      await cekJeda(conn, pendonor.id_pendonor, isian.tanggal, 0);
      await ubahStok(conn, selisihStok(null, isian));
    }
    const [hasil] = await conn.query(
      `INSERT INTO riwayat_donor
         (id_pendonor, id_admin, id_jadwal, id_permintaan, golongan_darah, jumlah_kantong, tanggal_donor, status_hasil)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [pendonor.id_pendonor, req.pengguna.id, isian.idJadwal, isian.idPermintaan,
        isian.golongan, Number(isian.jumlah), isian.tanggal, isian.status]
    );
    await perbaruiPendonor(conn, pendonor.id_pendonor, isian.golongan);
    return { status: 201, body: { pesan: 'Riwayat donor berhasil dicatat', data: { id: hasil.insertId } } };
  });
}

// PUT /api/riwayat/:id  (UC-17): stok disesuaikan dan tanggal donor terakhir dihitung ulang
async function ubahRiwayat(req, res, next) {
  return dalamTransaksi(res, next, async (conn) => {
    const [rows] = await conn.query('SELECT * FROM riwayat_donor WHERE id_riwayat = ? FOR UPDATE', [req.params.id]);
    const lama = rows[0];
    if (!lama) throw new GagalAturan(404, 'Data riwayat donor tidak ditemukan');
    await kunciPendonor(conn, lama.id_pendonor);
    const isian = ambilIsian(req.body);
    periksaIsian(isian);
    if (isian.status === 'berhasil') await cekJeda(conn, lama.id_pendonor, isian.tanggal, lama.id_riwayat);
    await ubahStok(conn, selisihStok(lama, isian));
    await conn.query(
      `UPDATE riwayat_donor
          SET id_jadwal = ?, id_permintaan = ?, golongan_darah = ?, jumlah_kantong = ?, tanggal_donor = ?, status_hasil = ?
        WHERE id_riwayat = ?`,
      [isian.idJadwal, isian.idPermintaan, isian.golongan, Number(isian.jumlah), isian.tanggal,
        isian.status, lama.id_riwayat]
    );
    await perbaruiPendonor(conn, lama.id_pendonor, isian.golongan);
    return { status: 200, body: { pesan: 'Riwayat donor berhasil diperbarui' } };
  });
}

// DELETE /api/riwayat/:id  (UC-17): stok dikurangi tanpa minus, tanggal donor terakhir dihitung ulang
async function hapusRiwayat(req, res, next) {
  return dalamTransaksi(res, next, async (conn) => {
    const [rows] = await conn.query('SELECT * FROM riwayat_donor WHERE id_riwayat = ? FOR UPDATE', [req.params.id]);
    const lama = rows[0];
    if (!lama) throw new GagalAturan(404, 'Data riwayat donor tidak ditemukan');
    await kunciPendonor(conn, lama.id_pendonor);
    await ubahStok(conn, selisihStok(lama, null));
    await conn.query('DELETE FROM riwayat_donor WHERE id_riwayat = ?', [lama.id_riwayat]);
    await perbaruiPendonor(conn, lama.id_pendonor, null);
    return { status: 200, body: { pesan: 'Riwayat donor berhasil dihapus' } };
  });
}

module.exports = {
  daftarRiwayat,
  detailRiwayat,
  buatRiwayat,
  ubahRiwayat,
  hapusRiwayat,
};