// Cria o banco, as tabelas e o primeiro administrador. Pode ser rodado várias vezes.
const fs = require('node:fs');
const path = require('node:path');
const mysql = require('mysql2/promise');
const bcrypt = require('bcryptjs');
const config = require('../src/config');

const DEMO = [
  ['0001', 'Ana Exemplo', 'ana@empresa.test', 'Analista de RH', 'Recursos Humanos', 'clt', '2024-03-11', 'ativo'],
  ['0002', 'Bruno Fictício', 'bruno@empresa.test', 'Operador de Máquinas', 'Produção', 'clt', '2023-07-03', 'ferias'],
  ['0003', 'Carla Teste', null, 'Auxiliar de Limpeza', 'Facilities', 'terceirizado', '2025-01-20', 'ativo'],
  ['0004', 'Diego Amostra', 'diego@empresa.test', 'Estagiário', 'Financeiro', 'estagio', '2026-02-02', 'ativo'],
  ['0005', 'Elisa Modelo', 'elisa@empresa.test', 'Técnica de Segurança', 'Produção', 'clt', '2022-10-17', 'afastado'],
];

async function main() {
  const { database, ...servidor } = config.db;
  if (!/^[A-Za-z0-9_]+$/.test(database)) throw new Error('DB_NAME deve ter apenas letras, números e _.');

  const conn = await mysql.createConnection({ ...servidor, charset: 'utf8mb4', multipleStatements: true });
  try {
    await conn.query(`CREATE DATABASE IF NOT EXISTS \`${database}\` CHARACTER SET utf8mb4`);
    await conn.query(`USE \`${database}\``);
    await conn.query(fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8'));
    console.log(`Banco "${database}" pronto.`);

    const { ADMIN_NOME = 'Administrador RH', ADMIN_EMAIL, ADMIN_SENHA } = process.env;
    const [[{ total }]] = await conn.query("SELECT COUNT(*) AS total FROM usuarios_rh WHERE perfil = 'admin'");
    if (total > 0) {
      console.log('Já existe administrador; nenhum foi criado.');
    } else if (!ADMIN_EMAIL || !ADMIN_SENHA || ADMIN_SENHA.length < 8) {
      throw new Error('Defina ADMIN_EMAIL e ADMIN_SENHA (mínimo 8 caracteres) no .env.');
    } else {
      await conn.execute(
        "INSERT INTO usuarios_rh (nome, email, senha_hash, perfil) VALUES (?, ?, ?, 'admin')",
        [ADMIN_NOME, ADMIN_EMAIL.trim().toLowerCase(), await bcrypt.hash(ADMIN_SENHA, 12)],
      );
      console.log(`Administrador criado: ${ADMIN_EMAIL}`);
    }

    if (process.argv.includes('--demo')) {
      for (const linha of DEMO) {
        await conn.execute(
          `INSERT IGNORE INTO colaboradores
             (matricula, nome, email, cargo, setor, vinculo, data_admissao, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          linha,
        );
      }
      console.log('Colaboradores fictícios inseridos.');
    }
  } finally {
    await conn.end();
  }
}

main().catch((erro) => {
  console.error('Falha ao preparar o banco:', erro.message || erro.code);
  process.exit(1);
});
