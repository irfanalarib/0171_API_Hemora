const pool = require('../config/db');
const { kosong } = require('../utils/validasi');

const KOLOM_PENDONOR = `id_pendonor AS id, nama_lengkap, email, golongan_darah, no_telepon,
  status_verifikasi, tanggal_donor_terakhir, tanggal_dibuat`;

// GET /api/pendonor?cari=&golongan=&status=  (REQ-17, REQ-23)
async function daftarPendonor(req, res, next) {
  try {
    const kondisi = [];
    const nilai = [];
    if (!kosong(req.query.cari)) {
      const kata = `%${String(req.query.cari).trim()}%`;
      kondisi.push('(nama_lengkap LIKE ? OR email LIKE ?)');
      nilai.push(kata, kata);
    }
    if (!kosong(req.query.golongan)) {
      kondisi.push('golongan_darah = ?');
      nilai.push(String(req.query.golongan).trim().toUpperCase());
    }
    if (!kosong(req.query.status)) {
      kondisi.push('status_verifikasi = ?');
      nilai.push(String(req.query.status).trim().toLowerCase());
    }
    const where = kondisi.length ? `WHERE ${kondisi.join(' AND ')}` : '';
    const [rows] = await pool.query(
      `SELECT ${KOLOM_PENDONOR} FROM pendonor ${where} ORDER BY nama_lengkap`,
      nilai
    );
    res.json({ pesan: 'Berhasil', data: rows });
  } catch (err) {
    next(err);
  }
}

// GET /api/pendonor/:id  (REQ-18)
async function detailPendonor(req, res, next) {
  try {
    const [rows] = await pool.query(
      `SELECT ${KOLOM_PENDONOR} FROM pendonor WHERE id_pendonor = ?`,
      [req.params.id]
    );
    if (rows.length === 0) {
      return res.status(404).json({ pesan: 'Data pendonor tidak ditemukan' });
    }
    res.json({ pesan: 'Berhasil', data: rows[0] });
  } catch (err) {
    next(err);
  }
}

module.exports = { daftarPendonor, detailPendonor };