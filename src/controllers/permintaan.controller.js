const fs = require('fs');
const pool = require('../config/db');
const { kosong } = require('../utils/validasi');
const { pathAbsolut } = require('../utils/berkas');

const KOLOM_PERMINTAAN = `p.id_permintaan AS id, p.id_pemohon, p.golongan_darah, p.jumlah_kantong,
  p.jumlah_disalurkan, p.nama_rumah_sakit_atau_lokasi, p.path_file_surat, p.status_permintaan,
  p.tanggal_dibuat, m.nama_lengkap AS nama_pemohon, m.no_telepon AS telepon_pemohon`;

const DARI_PERMINTAAN = 'FROM permintaan_darah p JOIN pemohon m ON m.id_pemohon = p.id_pemohon';

// Mengambil satu permintaan beserta data Pemohon
async function ambilPermintaan(id) {
  const [rows] = await pool.query(
    `SELECT ${KOLOM_PERMINTAAN} ${DARI_PERMINTAAN} WHERE p.id_permintaan = ?`,
    [id]
  );
  return rows[0] || null;
}

// Admin boleh semua, Pemohon hanya miliknya (REQ-59, REQ-94)
function bolehAkses(pengguna, permintaan) {
  return pengguna.peran === 'admin' ||
    (pengguna.peran === 'pemohon' && Number(permintaan.id_pemohon) === Number(pengguna.id));
}

// GET /api/permintaan?cari=&status=  (REQ-42, REQ-43, REQ-46)
async function daftarPermintaan(req, res, next) {
  try {
    const kondisi = [];
    const nilai = [];
    if (req.pengguna.peran === 'pemohon') {
      kondisi.push('p.id_pemohon = ?');
      nilai.push(req.pengguna.id);
    }
    if (!kosong(req.query.cari)) {
      const kata = `%${String(req.query.cari).trim()}%`;
      kondisi.push('(m.nama_lengkap LIKE ? OR p.golongan_darah LIKE ? OR p.nama_rumah_sakit_atau_lokasi LIKE ?)');
      nilai.push(kata, kata, kata);
    }
    if (!kosong(req.query.status)) {
      kondisi.push('p.status_permintaan = ?');
      nilai.push(String(req.query.status).trim().toLowerCase());
    }
    const where = kondisi.length ? `WHERE ${kondisi.join(' AND ')}` : '';
    const [rows] = await pool.query(
      `SELECT ${KOLOM_PERMINTAAN} ${DARI_PERMINTAAN} ${where} ORDER BY p.tanggal_dibuat DESC`,
      nilai
    );
    res.json({ pesan: 'Berhasil', data: rows });
  } catch (err) {
    next(err);
  }
}

// GET /api/permintaan/aktif?cari=  (REQ-57, REQ-58): golongan Pendonor tampil lebih dulu
async function daftarAktif(req, res, next) {
  try {
    const [akun] = await pool.query(
      'SELECT golongan_darah FROM pendonor WHERE id_pendonor = ?',
      [req.pengguna.id]
    );
    const golonganPendonor = akun[0] ? akun[0].golongan_darah : null;

    const nilai = [];
    let cari = '';
    if (!kosong(req.query.cari)) {
      const kata = `%${String(req.query.cari).trim()}%`;
      cari = 'AND (golongan_darah LIKE ? OR nama_rumah_sakit_atau_lokasi LIKE ?)';
      nilai.push(kata, kata);
    }
    nilai.push(golonganPendonor);

    const [rows] = await pool.query(
      `SELECT id_permintaan AS id, golongan_darah, jumlah_kantong, nama_rumah_sakit_atau_lokasi,
              status_permintaan, tanggal_dibuat
         FROM permintaan_darah
        WHERE status_permintaan IN ('menunggu', 'disetujui') ${cari}
        ORDER BY (golongan_darah = ?) DESC, tanggal_dibuat DESC`,
      nilai
    );
    res.json({ pesan: 'Berhasil', data: rows });
  } catch (err) {
    next(err);
  }
}

// GET /api/permintaan/:id  (REQ-42, REQ-47): termasuk stok tersedia
async function detailPermintaan(req, res, next) {
  try {
    const permintaan = await ambilPermintaan(req.params.id);
    if (!permintaan) {
      return res.status(404).json({ pesan: 'Data permintaan tidak ditemukan' });
    }
    if (!bolehAkses(req.pengguna, permintaan)) {
      return res.status(403).json({ pesan: 'Anda tidak berhak mengakses permintaan ini' });
    }
    const [stok] = await pool.query(
      'SELECT jumlah_kantong FROM stok_darah WHERE golongan_darah = ?',
      [permintaan.golongan_darah]
    );
    res.json({
      pesan: 'Berhasil',
      data: { ...permintaan, stok_tersedia: stok[0] ? stok[0].jumlah_kantong : 0 },
    });
  } catch (err) {
    next(err);
  }
}

// GET /api/permintaan/:id/surat  (REQ-94, REQ-96)
async function unduhSurat(req, res, next) {
  try {
    const permintaan = await ambilPermintaan(req.params.id);
    if (!permintaan) {
      return res.status(404).json({ pesan: 'Data permintaan tidak ditemukan' });
    }
    if (!bolehAkses(req.pengguna, permintaan)) {
      return res.status(403).json({ pesan: 'Anda tidak berhak mengakses surat ini' });
    }
    const lokasiFile = pathAbsolut(permintaan.path_file_surat);
    if (!fs.existsSync(lokasiFile)) {
      return res.status(404).json({ pesan: 'File tidak ditemukan' });
    }
    res.sendFile(lokasiFile);
  } catch (err) {
    next(err);
  }
}

module.exports = {
  daftarPermintaan,
  daftarAktif,
  detailPermintaan,
  unduhSurat,
};