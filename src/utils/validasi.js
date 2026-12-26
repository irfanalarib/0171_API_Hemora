const GOLONGAN_DARAH = ['A', 'B', 'AB', 'O'];
const REGEX_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Nama: huruf (termasuk huruf beraksen), spasi, titik, dan apostrof
const REGEX_NAMA = /^[\p{L} .']+$/u;

// Nomor telepon: diawali 08, total 10 sampai 13 angka
const REGEX_TELEPON = /^08[0-9]{8,11}$/;

// Tanggal berformat YYYY-MM-DD
const REGEX_TANGGAL = /^\d{4}-\d{2}-\d{2}$/;

// Batas panjang isian (mengikuti Kamus Data dan REQ-3)
const BATAS = {
  NAMA_MIN: 3,
  NAMA_MAX: 120,
  EMAIL_MAX: 120,
  SANDI_MIN: 8,
  SANDI_MAX: 72, // batas panjang yang diproses bcrypt
};

// true jika nilai tidak dikirim, null, atau hanya berisi spasi
function kosong(nilai) {
  return nilai === undefined || nilai === null || String(nilai).trim() === '';
}

// true jika nama sesuai aturan dan memuat minimal satu huruf
function namaValid(nama) {
  return nama.length >= BATAS.NAMA_MIN &&
    nama.length <= BATAS.NAMA_MAX &&
    REGEX_NAMA.test(nama) &&
    /\p{L}/u.test(nama);
}

// true jika kata sandi 8-72 karakter tanpa spasi
function sandiValid(sandi) {
  return sandi.length >= BATAS.SANDI_MIN &&
    sandi.length <= BATAS.SANDI_MAX &&
    !/\s/.test(sandi);
}

// true jika nilai berupa bilangan bulat 0 atau lebih (REQ-34: stok tidak pernah minus)
// Batas atas mengikuti INT UNSIGNED di MySQL
function bilanganValid(nilai) {
  if (kosong(nilai)) return false;
  const angka = Number(nilai);
  return Number.isInteger(angka) && angka >= 0 && angka <= 4294967295;
}

// true jika tanggal berformat YYYY-MM-DD dan ada di kalender
function tanggalValid(nilai) {
  if (kosong(nilai) || !REGEX_TANGGAL.test(nilai)) return false;
  const [tahun, bulan, hari] = nilai.split('-').map(Number);
  const tgl = new Date(Date.UTC(tahun, bulan - 1, hari));
  return tgl.getUTCFullYear() === tahun && tgl.getUTCMonth() === bulan - 1 && tgl.getUTCDate() === hari;
}

// Tanggal hari ini (waktu server) berformat YYYY-MM-DD
function hariIni() {
  const s = new Date();
  return `${s.getFullYear()}-${String(s.getMonth() + 1).padStart(2, '0')}-${String(s.getDate()).padStart(2, '0')}`;
}

module.exports = {
  GOLONGAN_DARAH,
  REGEX_EMAIL,
  REGEX_TELEPON,
  BATAS,
  kosong,
  namaValid,
  sandiValid,
  bilanganValid,
  tanggalValid,
  hariIni,
};