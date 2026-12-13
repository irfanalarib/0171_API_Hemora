const express = require('express');
const { verifikasiToken, izinkanPeran } = require('../middleware/auth');
const { lihatProfil } = require('../controllers/profil.controller');

const router = express.Router();

// Hanya Pendonor dan Pemohon; Admin mendapat 403 (REQ-14)
router.get('/', verifikasiToken, izinkanPeran('pendonor', 'pemohon'), lihatProfil);

module.exports = router;
