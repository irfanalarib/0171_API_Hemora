const GOLONGAN_DARAH = ['A', 'B', 'AB', 'O'];
const REGEX_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// true jika nilai tidak dikirim, null, atau hanya berisi spasi
function kosong(nilai) {
  return nilai === undefined || nilai === null || String(nilai).trim() === '';
}

module.exports = { GOLONGAN_DARAH, REGEX_EMAIL, kosong };
