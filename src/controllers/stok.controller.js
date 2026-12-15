const pool = require('../config/db');
const { kosong } = require('../utils/validasi');

// Kolom yang dikirim ke aplikasi; stok_menipis dihitung langsung oleh MySQL (REQ-35)
const KOLOM_STOK = `id_stok AS id, golongan_darah, jumlah_kantong, batas_minimum,
  terakhir_diperbarui, (jumlah_kantong <= batas_minimum) AS stok_menipis`;

// Mengubah 0/1 dari MySQL menjadi true/false
function rapikan(baris) {
  return { ...baris, stok_menipis: Boolean(baris.stok_menipis) };
}

// GET /api/stok?cari=A  (UC-08, UC-14, REQ-30, REQ-31)
async function daftarStok(req, res, next) {
  try {
    const cari = kosong(req.query.cari) ? null : String(req.query.cari).trim().toUpperCase();
    let rows;
    if (cari) {
      [rows] = await pool.query(
        `SELECT ${KOLOM_STOK} FROM stok_darah WHERE golongan_darah LIKE ? ORDER BY golongan_darah`,
        [`%${cari}%`]
      );
    } else {
      [rows] = await pool.query(`SELECT ${KOLOM_STOK} FROM stok_darah ORDER BY golongan_darah`);
    }
    res.json({ pesan: 'Berhasil', data: rows.map(rapikan) });
  } catch (err) {
    next(err);
  }
}

// GET /api/stok/:id
async function detailStok(req, res, next) {
  try {
    const [rows] = await pool.query(`SELECT ${KOLOM_STOK} FROM stok_darah WHERE id_stok = ?`, [req.params.id]);
    if (rows.length === 0) {
      return res.status(404).json({ pesan: 'Data stok tidak ditemukan' });
    }
    res.json({ pesan: 'Berhasil', data: rapikan(rows[0]) });
  } catch (err) {
    next(err);
  }
}

module.exports = { daftarStok, detailStok };