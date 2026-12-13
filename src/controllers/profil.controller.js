const pool = require('../config/db');

// GET /api/profil  (UC-04: data awal halaman Profil)
async function lihatProfil(req, res, next) {
  try {
    const { id, peran } = req.pengguna;
    let rows;
    if (peran === 'pendonor') {
      [rows] = await pool.query(
        `SELECT id_pendonor AS id, nama_lengkap, email, golongan_darah, no_telepon,
                status_verifikasi, tanggal_donor_terakhir, tanggal_dibuat
           FROM pendonor WHERE id_pendonor = ?`,
        [id]
      );
    } else {
      [rows] = await pool.query(
        `SELECT id_pemohon AS id, nama_lengkap, email, golongan_darah, no_telepon, tanggal_dibuat
           FROM pemohon WHERE id_pemohon = ?`,
        [id]
      );
    }

    if (rows.length === 0) {
      return res.status(404).json({ pesan: 'Akun tidak ditemukan' });
    }
    res.json({ pesan: 'Berhasil', data: { peran, ...rows[0] } });
  } catch (err) {
    next(err);
  }
}

module.exports = { lihatProfil };
