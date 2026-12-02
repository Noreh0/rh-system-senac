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

// [matrícula, nome, setor, admissão, desligamento, motivo]
const DEMO_DESLIGADOS = [
  ['0006', 'Fábio Simulado', 'Produção', '2023-02-06', 3, 'demissao'],
  ['0007', 'Gisele Ensaio', 'Financeiro', '2024-05-13', 6, 'pedido'],
];

/** Ocorrências fictícias nos últimos 8 meses, só para os gráficos terem o que mostrar. */
async function inserirHistoricoDemo(conn) {
  const [[{ total }]] = await conn.query('SELECT COUNT(*) AS total FROM ocorrencias');
  if (total > 0) return;
  const mesesAtras = (n, dia) => {
    const d = new Date();
    return new Date(Date.UTC(d.getFullYear(), d.getMonth() - n, dia)).toISOString().slice(0, 10);
  };
  for (const [matricula, nome, setor, admissao, meses, motivo] of DEMO_DESLIGADOS) {
    await conn.execute(
      `INSERT IGNORE INTO colaboradores
         (matricula, nome, cargo, setor, data_admissao, status, data_desligamento, motivo_desligamento)
       VALUES (?, ?, 'Assistente', ?, ?, 'desligado', ?, ?)`,
      [matricula, nome, setor, admissao, mesesAtras(meses, 10), motivo],
    );
  }
  // Só pessoas da demonstração (matrícula E nome), nunca cadastros reais
  const nomes = DEMO.map((l) => l[1]);
  const [pessoas] = await conn.query('SELECT id FROM colaboradores WHERE nome IN (?) ORDER BY matricula', [nomes]);
  for (let mes = 1; mes <= 8; mes += 1) {
    for (const [i, p] of pessoas.entries()) {
      const registros = [];
      if ((mes + i) % 2 === 0) registros.push(['hora_extra', null, 1 + ((mes * (i + 2)) % 5)]);
      if ((mes + i) % 4 === 0) registros.push(['falta', 1, null]);
      if ((mes + i * 3) % 5 === 0) registros.push(['atestado', 1 + (mes % 3), null]);
      if (mes === 3 && i === 4) registros.push(['afastamento', 20, null]);
      for (const [tipo, dias, horas] of registros) {
        await conn.execute(
          'INSERT INTO ocorrencias (colaborador_id, tipo, data, dias, horas) VALUES (?, ?, ?, ?, ?)',
          [p.id, tipo, mesesAtras(mes, 5 + i * 3), dias, horas],
        );
      }
    }
  }
  console.log('Histórico fictício inserido.');
}

async function main() {
  const { database, ...servidor } = config.db;
  if (!/^[A-Za-z0-9_]+$/.test(database)) throw new Error('DB_NAME deve ter apenas letras, números e _.');

  const conn = await mysql.createConnection({ ...servidor, charset: 'utf8mb4', multipleStatements: true });
  try {
    await conn.query(`CREATE DATABASE IF NOT EXISTS \`${database}\` CHARACTER SET utf8mb4`);
    await conn.query(`USE \`${database}\``);
    await conn.query(fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8'));
    // Colunas que entraram depois da primeira versão
    const [colunas] = await conn.query("SHOW COLUMNS FROM colaboradores LIKE 'motivo_desligamento'");
    if (!colunas.length) {
      await conn.query(
        "ALTER TABLE colaboradores ADD COLUMN motivo_desligamento ENUM('demissao','pedido','outro') NULL AFTER data_desligamento",
      );
    }
    const [titulo] = await conn.query("SHOW COLUMNS FROM documentos LIKE 'titulo'");
    if (!titulo.length) {
      await conn.query('ALTER TABLE documentos ADD COLUMN titulo VARCHAR(80) NULL AFTER cid');
    }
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
      await inserirHistoricoDemo(conn);
    }
  } finally {
    await conn.end();
  }
}

main().catch((erro) => {
  console.error('Falha ao preparar o banco:', erro.message || erro.code);
  process.exit(1);
});
