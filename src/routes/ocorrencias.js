// Faltas, atestados, afastamentos e horas extras, e os indicadores calculados deles.
const express = require('express');
const db = require('../db');
const { calcular, mesesEntre } = require('../indicadores-regras');
const { hojeLocal, somarAnos, somarDias } = require('../ferias-regras');
const { validar, idDaRota, ErroHttp } = require('../validate');
const { exigirLogin } = require('../auth');

const ocorrencias = express.Router();
const indicadores = express.Router();
ocorrencias.use(exigirLogin);
indicadores.use(exigirLogin);

const TIPOS = ['falta', 'atestado', 'afastamento', 'hora_extra'];
const erro = (campo, texto) => { throw new ErroHttp(422, 'Confira os campos destacados.', { [campo]: texto }); };

ocorrencias.get('/colaborador/:id', async (req, res) => {
  const id = idDaRota(req);
  const [[c]] = await db.execute('SELECT id, nome FROM colaboradores WHERE id = ?', [id]);
  if (!c) throw new ErroHttp(404, 'Colaborador não encontrado.');
  const [lista] = await db.execute(
    'SELECT id, tipo, data, dias, horas, observacao FROM ocorrencias WHERE colaborador_id = ? ORDER BY data DESC, id DESC LIMIT 100',
    [id],
  );
  res.json({ colaborador: c, ocorrencias: lista });
});

ocorrencias.post('/', async (req, res) => {
  const d = validar(req.body, {
    colaborador_id: { tipo: 'inteiro', obrigatorio: true },
    tipo: { opcoes: TIPOS, obrigatorio: true },
    data: { tipo: 'data', obrigatorio: true },
    quantidade: { max: 7, obrigatorio: true },
    observacao: { max: 200 },
  });
  const quantidade = Number(d.quantidade.replace(',', '.'));
  const horaExtra = d.tipo === 'hora_extra';
  if (horaExtra && !(quantidade > 0 && quantidade <= 24)) erro('quantidade', 'Informe de 0,25 a 24 horas.');
  if (!horaExtra && !(Number.isInteger(quantidade) && quantidade >= 1 && quantidade <= 730)) {
    erro('quantidade', 'Informe os dias (número inteiro de 1 a 730).');
  }
  const [[c]] = await db.execute('SELECT id FROM colaboradores WHERE id = ?', [d.colaborador_id]);
  if (!c) throw new ErroHttp(404, 'Colaborador não encontrado.');

  const [r] = await db.execute(
    'INSERT INTO ocorrencias (colaborador_id, tipo, data, dias, horas, observacao) VALUES (?, ?, ?, ?, ?, ?)',
    [c.id, d.tipo, d.data, horaExtra ? null : quantidade, horaExtra ? quantidade : null, d.observacao],
  );
  res.status(201).json({ id: r.insertId });
});

ocorrencias.delete('/:id', async (req, res) => {
  const [r] = await db.execute('DELETE FROM ocorrencias WHERE id = ?', [idDaRota(req)]);
  if (!r.affectedRows) throw new ErroHttp(404, 'Ocorrência não encontrada.');
  res.status(204).end();
});

indicadores.get('/', async (req, res) => {
  const hoje = hojeLocal();
  // padrão: os últimos 12 meses, contando o atual
  const padraoDe = somarDias(somarAnos(`${hoje.slice(0, 7)}-01`, -1), 32).slice(0, 7);
  const filtro = validar(
    { de: req.query.de, ate: req.query.ate, setor: req.query.setor },
    { de: { tipo: 'data' }, ate: { tipo: 'data' }, setor: { max: 100 } },
  );
  const de = filtro.de ?? `${padraoDe}-01`;
  const ate = filtro.ate ?? hoje;
  if (de > ate) erro('de', 'O início é depois do fim.');
  if (mesesEntre(de, ate).length > 36) erro('de', 'Escolha um período de até 36 meses.');

  const [todos] = await db.query(
    'SELECT id, setor, data_admissao, data_desligamento, motivo_desligamento FROM colaboradores',
  );
  const colaboradores = filtro.setor ? todos.filter((c) => c.setor === filtro.setor) : todos;
  // 730 dias é o maior registro: nada anterior a isso alcança o período
  const [registros] = await db.execute(
    'SELECT colaborador_id, tipo, data, dias, horas FROM ocorrencias WHERE data BETWEEN ? AND ?',
    [somarDias(de, -730), ate],
  );

  res.json({
    de,
    ate,
    setoresDisponiveis: [...new Set(todos.map((c) => c.setor))].sort((a, b) => a.localeCompare(b, 'pt-BR')),
    ...calcular({ colaboradores, ocorrencias: registros, de, ate }),
  });
});

module.exports = { ocorrencias, indicadores };
