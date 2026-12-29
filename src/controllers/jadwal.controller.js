const pool = require('../config/db');
const { kosong, bilanganValid, tanggalValid, hariIni } = require('../utils/validasi');

const STATUS_JADWAL = ['aktif', 'penuh', 'selesai', 'dibatalkan'];
const JEDA_HARI = 60;
const BATAS_JADWAL = { LOKASI: 150, ALAMAT: 255, WAKTU: 50 };

const KOLOM_JADWAL = `j.id_jadwal AS id, j.id_admin, j.id_pendonor, j.nama_lokasi, j.alamat_lokasi,
  j.tanggal_jadwal, j.waktu_jadwal, j.kuota, j.status_jadwal,
  IF(j.id_pendonor IS NULL, 'kegiatan', 'pribadi') AS jenis, d.nama_lengkap AS nama_pendonor`;

const DARI_JADWAL = 'FROM jadwal_donor j LEFT JOIN pendonor d ON d.id_pendonor = j.id_pendonor';

// Mengambil satu jadwal beserta jenis dan nama pendonor (jadwal pribadi)
async function ambilJadwal(id) {
  const [rows] = await pool.query(`SELECT ${KOLOM_JADWAL} ${DARI_JADWAL} WHERE j.id_jadwal = ?`, [id]);
  return rows[0] || null;
}

// Admin semua; Pendonor jadwal kegiatan dan jadwal pribadi miliknya
function bolehLihat(pengguna, jadwal) {
  return pengguna.peran === 'admin' ||
    jadwal.id_pendonor === null ||
    Number(jadwal.id_pendonor) === Number(pengguna.id);
}

// Admin semua; Pendonor hanya jadwal pribadi miliknya
function bolehKelola(pengguna, jadwal) {
  return pengguna.peran === 'admin' ||
    (jadwal.id_pendonor !== null && Number(jadwal.id_pendonor) === Number(pengguna.id));
}

// Merapikan isian jadwal dari body
function ambilIsian(body) {
  const { nama_lokasi, alamat_lokasi, tanggal_jadwal, waktu_jadwal, kuota, status_jadwal } = body || {};
  const teks = (nilai) => (kosong(nilai) ? '' : String(nilai).trim());
  return {
    lokasi: teks(nama_lokasi),
    alamat: teks(alamat_lokasi),
    tanggal: teks(tanggal_jadwal),
    waktu: teks(waktu_jadwal),
    kuota,
    status: teks(status_jadwal).toLowerCase(),
  };
}

// Memeriksa isian jadwal; kuota hanya diperiksa untuk jadwal kegiatan
function cekIsian(isian, { pribadi, cekTanggalLewat }) {
  if (!isian.lokasi || isian.lokasi.length > BATAS_JADWAL.LOKASI) {
    return 'Nama lokasi wajib diisi (maksimal 150 karakter)';
  }
  if (!isian.alamat || isian.alamat.length > BATAS_JADWAL.ALAMAT) {
    return 'Alamat lokasi wajib diisi (maksimal 255 karakter)';
  }
  if (!tanggalValid(isian.tanggal)) return 'Tanggal jadwal harus berformat YYYY-MM-DD';
  if (cekTanggalLewat && isian.tanggal < hariIni()) return 'Tanggal tidak boleh sebelum hari ini';
  if (!isian.waktu || isian.waktu.length > BATAS_JADWAL.WAKTU) {
    return 'Waktu jadwal wajib diisi (maksimal 50 karakter)';
  }
  if (!pribadi && (!bilanganValid(isian.kuota) || Number(isian.kuota) < 1)) return 'Kuota minimal 1';
  if (!STATUS_JADWAL.includes(isian.status)) {
    return 'Status jadwal harus aktif, penuh, selesai, atau dibatalkan';
  }
  return null;
}

// Jadwal pribadi: pendonor harus terverifikasi dan tanggal lolos jeda 60 hari
async function cekPendonor(idPendonor, tanggal) {
  const [rows] = await pool.query(
    `SELECT status_verifikasi, DATE_ADD(tanggal_donor_terakhir, INTERVAL ? DAY) AS boleh_donor
       FROM pendonor WHERE id_pendonor = ?`,
    [JEDA_HARI, idPendonor]
  );
  const pendonor = rows[0];
  if (!pendonor) return { status: 404, pesan: 'Data pendonor tidak ditemukan' };
  if (pendonor.status_verifikasi !== 'terverifikasi') {
    return { status: 409, pesan: 'Jadwal pribadi hanya dapat dibuat oleh pendonor terverifikasi' };
  }
  if (pendonor.boleh_donor && tanggal < pendonor.boleh_donor) {
    return {
      status: 409,
      pesan: `Tanggal jadwal masih dalam masa jeda ${JEDA_HARI} hari. Dapat donor kembali mulai ${pendonor.boleh_donor}`,
    };
  }
  return null;
}

// GET /api/jadwal?cari=&status=  (UC-06, UC-16): jadwal mendatang tampil lebih dulu.
// Pendonor hanya melihat jadwal kegiatan berstatus 'aktif' dan jadwal pribadi miliknya (REQ-66)
async function daftarJadwal(req, res, next) {
  try {
    const kondisi = [];
    const nilai = [];
    if (req.pengguna.peran === 'pendonor') {
      kondisi.push("((j.id_pendonor IS NULL AND j.status_jadwal = 'aktif') OR j.id_pendonor = ?)");
      nilai.push(req.pengguna.id);
    }
    if (!kosong(req.query.cari)) {
      const kata = `%${String(req.query.cari).trim()}%`;
      kondisi.push('(j.nama_lokasi LIKE ? OR j.alamat_lokasi LIKE ? OR j.tanggal_jadwal LIKE ? OR d.nama_lengkap LIKE ?)');
      nilai.push(kata, kata, kata, kata);
    }
    if (!kosong(req.query.status)) {
      kondisi.push('j.status_jadwal = ?');
      nilai.push(String(req.query.status).trim().toLowerCase());
    }
    const where = kondisi.length ? `WHERE ${kondisi.join(' AND ')}` : '';
    const [rows] = await pool.query(
      `SELECT ${KOLOM_JADWAL} ${DARI_JADWAL} ${where}
        ORDER BY (j.tanggal_jadwal < CURDATE()), j.tanggal_jadwal, j.id_jadwal`,
      nilai
    );
    res.json({ pesan: 'Berhasil', data: rows });
  } catch (err) {
    next(err);
  }
}

// GET /api/jadwal/:id
async function detailJadwal(req, res, next) {
  try {
    const jadwal = await ambilJadwal(req.params.id);
    if (!jadwal) return res.status(404).json({ pesan: 'Data jadwal tidak ditemukan' });
    if (!bolehLihat(req.pengguna, jadwal)) {
      return res.status(403).json({ pesan: 'Anda tidak berhak mengakses jadwal ini' });
    }
    res.json({ pesan: 'Berhasil', data: jadwal });
  } catch (err) {
    next(err);
  }
}

// POST /api/jadwal  (UC-16 Admin: jadwal kegiatan; UC-06 Pendonor: jadwal pribadi kuota 1)
async function buatJadwal(req, res, next) {
  try {
    const pribadi = req.pengguna.peran === 'pendonor';
    const isian = ambilIsian(req.body);
    isian.status = pribadi ? 'aktif' : (isian.status || 'aktif');
    const pesan = cekIsian(isian, { pribadi, cekTanggalLewat: true });
    if (pesan) return res.status(400).json({ pesan });

    if (pribadi) {
      const gagal = await cekPendonor(req.pengguna.id, isian.tanggal);
      if (gagal) return res.status(gagal.status).json({ pesan: gagal.pesan });
    }

    const [hasil] = await pool.query(
      `INSERT INTO jadwal_donor
         (id_admin, id_pendonor, nama_lokasi, alamat_lokasi, tanggal_jadwal, waktu_jadwal, kuota, status_jadwal)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [pribadi ? null : req.pengguna.id, pribadi ? req.pengguna.id : null, isian.lokasi, isian.alamat,
        isian.tanggal, isian.waktu, pribadi ? 1 : Number(isian.kuota), isian.status]
    );
    res.status(201).json({
      pesan: pribadi ? 'Jadwal pribadi berhasil dibuat' : 'Jadwal donor berhasil dibuat',
      data: { id: hasil.insertId },
    });
  } catch (err) {
    next(err);
  }
}

// PUT /api/jadwal/:id  (UC-06, UC-16): Pendonor tidak dapat mengubah status
async function ubahJadwal(req, res, next) {
  try {
    const lama = await ambilJadwal(req.params.id);
    if (!lama) return res.status(404).json({ pesan: 'Data jadwal tidak ditemukan' });
    if (!bolehKelola(req.pengguna, lama)) {
      return res.status(403).json({ pesan: 'Anda tidak berhak mengubah jadwal ini' });
    }

    const pribadi = lama.id_pendonor !== null;
    const isian = ambilIsian(req.body);
    if (req.pengguna.peran === 'pendonor' || !isian.status) isian.status = lama.status_jadwal;
    const tanggalDiubah = isian.tanggal !== lama.tanggal_jadwal;
    const pesan = cekIsian(isian, { pribadi, cekTanggalLewat: tanggalDiubah });
    if (pesan) return res.status(400).json({ pesan });

    if (pribadi && tanggalDiubah) {
      const gagal = await cekPendonor(lama.id_pendonor, isian.tanggal);
      if (gagal) return res.status(gagal.status).json({ pesan: gagal.pesan });
    }

    await pool.query(
      `UPDATE jadwal_donor
          SET nama_lokasi = ?, alamat_lokasi = ?, tanggal_jadwal = ?, waktu_jadwal = ?, kuota = ?, status_jadwal = ?
        WHERE id_jadwal = ?`,
      [isian.lokasi, isian.alamat, isian.tanggal, isian.waktu,
        pribadi ? 1 : Number(isian.kuota), isian.status, lama.id]
    );
    res.json({ pesan: 'Jadwal berhasil diperbarui' });
  } catch (err) {
    next(err);
  }
}

// DELETE /api/jadwal/:id  (UC-06, UC-16): jadwal yang dirujuk riwayat tidak dapat dihapus
async function hapusJadwal(req, res, next) {
  try {
    const jadwal = await ambilJadwal(req.params.id);
    if (!jadwal) return res.status(404).json({ pesan: 'Data jadwal tidak ditemukan' });
    if (!bolehKelola(req.pengguna, jadwal)) {
      return res.status(403).json({ pesan: 'Anda tidak berhak menghapus jadwal ini' });
    }
    await pool.query('DELETE FROM jadwal_donor WHERE id_jadwal = ?', [jadwal.id]);
    res.json({ pesan: 'Jadwal berhasil dihapus' });
  } catch (err) {
    if (err.code === 'ER_ROW_IS_REFERENCED_2') {
      return res.status(409).json({ pesan: 'Jadwal tidak dapat dihapus karena masih dirujuk riwayat donor' });
    }
    next(err);
  }
}

module.exports = {
  daftarJadwal,
  detailJadwal,
  buatJadwal,
  ubahJadwal,
  hapusJadwal,
};