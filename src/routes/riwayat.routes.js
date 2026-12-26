const express = require('express');
const { verifikasiToken, izinkanPeran } = require('../middleware/auth');
const {
  daftarRiwayat,
  detailRiwayat,
  buatRiwayat,
  ubahRiwayat,
  hapusRiwayat,
} = require('../controllers/riwayat.controller');

const router = express.Router();

// Semua endpoint riwayat wajib login (REQ-11)
router.use(verifikasiToken);

// Admin: semua riwayat; Pendonor: miliknya (UC-07)
router.get('/', izinkanPeran('admin', 'pendonor'), daftarRiwayat);
router.get('/:id', izinkanPeran('admin', 'pendonor'), detailRiwayat);

// Admin: catat, ubah, dan hapus riwayat (UC-17)
router.post('/', izinkanPeran('admin'), buatRiwayat);
router.put('/:id', izinkanPeran('admin'), ubahRiwayat);
router.delete('/:id', izinkanPeran('admin'), hapusRiwayat);

module.exports = router;