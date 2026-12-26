const express = require('express');
const { verifikasiToken, izinkanPeran } = require('../middleware/auth');
const {
  daftarJadwal,
  detailJadwal,
  buatJadwal,
  ubahJadwal,
  hapusJadwal,
} = require('../controllers/jadwal.controller');

const router = express.Router();

// Semua endpoint jadwal wajib login (REQ-11)
router.use(verifikasiToken);

// Admin: kelola semua jadwal; Pendonor: lihat kegiatan dan kelola jadwal pribadi miliknya
router.get('/', izinkanPeran('admin', 'pendonor'), daftarJadwal);
router.get('/:id', izinkanPeran('admin', 'pendonor'), detailJadwal);
router.post('/', izinkanPeran('admin', 'pendonor'), buatJadwal);
router.put('/:id', izinkanPeran('admin', 'pendonor'), ubahJadwal);
router.delete('/:id', izinkanPeran('admin', 'pendonor'), hapusJadwal);

module.exports = router;