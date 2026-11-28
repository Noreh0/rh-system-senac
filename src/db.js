const mysql = require('mysql2/promise');
const config = require('./config');

const pool = mysql.createPool({
  ...config.db,
  charset: 'utf8mb4',
  dateStrings: true, // DATE chega como 'AAAA-MM-DD', sem conversão de fuso
  connectionLimit: 10,
});

module.exports = pool;
