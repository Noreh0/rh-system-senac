// Monta as respostas consultando o banco. Nada daqui é enviado para fora.
const db = require('../db');
const { calcularPeriodos, montarAvisos, hojeLocal, somarAnos, VINCULOS_COM_FERIAS } = require('../ferias-regras');
const { avisoDePagamento, avisosDeEpi } = require('../prazos-regras');
const { TIPOS } = require('../documentos/analise');
const { normalizar } = require('./interpretar');

const VINCULOS = { clt: 'CLT', terceirizado: 'Terceirizado', estagio: 'Estágio', pj: 'PJ', aprendiz: 'Aprendiz' };
const STATUS = { ativo: 'Ativo', ferias: 'Férias', afastado: 'Afastado', desligado: 'Desligado' };
const dataBr = (iso) => iso.split('-').reverse().join('/');
const LIMITE = 15;

const resposta = (texto, itens = []) => ({
  texto,
  itens: itens.length > LIMITE ? [...itens.slice(0, LIMITE), `… e mais ${itens.length - LIMITE}.`] : itens,
});

function dados(c) {
  return resposta(`${c.nome}, matrícula ${c.matricula}.`, [
    `Cargo: ${c.cargo}`,
    `Setor: ${c.setor}`,
    `Vínculo: ${VINCULOS[c.vinculo]}`,
    `Situação: ${STATUS[c.status]}`,
    `Admissão: ${dataBr(c.data_admissao)}`,
    `E-mail: ${c.email ?? 'não cadastrado'}`,
  ]);
}

async function ferias(c) {
  const [registros] = await db.query('SELECT colaborador_id, periodo, data_inicio, dias, abono_dias FROM ferias');
  if (!c) {
    const [pessoas] = await db.query(
      "SELECT id, nome, matricula, setor, data_admissao FROM colaboradores WHERE status <> 'desligado' AND vinculo IN (?)",
      [VINCULOS_COM_FERIAS],
    );
    const avisos = montarAvisos(pessoas, registros, hojeLocal());
    return resposta(avisos.length ? 'Avisos de férias, do mais urgente ao menos urgente:' : 'Nenhum aviso de férias agora.',
      avisos.map((a) => a.titulo));
  }
  if (!VINCULOS_COM_FERIAS.includes(c.vinculo)) {
    return resposta(`${c.nome} é ${VINCULOS[c.vinculo]}: o sistema só controla férias de CLT e aprendiz.`);
  }
  if (c.status === 'desligado') return resposta(`${c.nome} está desligado(a).`);

  const periodos = calcularPeriodos(c.data_admissao, registros.filter((r) => r.colaborador_id === c.id), hojeLocal());
  const itens = periodos.flatMap((p) => [
    ...(p.saldo > 0
      ? [`${p.numero}º período: saldo de ${p.saldo} dias, começar até ${dataBr(p.limite_inicio)}`
        + `${p.situacao === 'vencida' ? ' (VENCIDO)' : ''}`
        + `${['em_aquisicao', 'a_completar'].includes(p.situacao) ? `, ainda em aquisição até ${dataBr(p.aquisitivo_fim)}` : ''}`]
      : []),
    ...p.registros.filter((r) => r.data_inicio && r.data_inicio >= hojeLocal())
      .map((r) => `Programadas: ${r.dias} dias a partir de ${dataBr(r.data_inicio)}`),
  ]);
  return resposta(itens.length ? `Férias de ${c.nome}:` : `${c.nome} não tem férias pendentes.`, itens);
}

async function epi(c) {
  const [entregas] = await db.query(`
    SELECT e.id, e.colaborador_id, e.data_entrega, e.trocar_ate, ca.numero AS ca_numero,
           ca.equipamento, ca.validade AS ca_validade, p.nome
      FROM entregas_epi e
      JOIN cas ca ON ca.id = e.ca_id
      JOIN colaboradores p ON p.id = e.colaborador_id
     WHERE e.devolvido_em IS NULL AND p.status <> 'desligado'`);
  if (!c) {
    const avisos = avisosDeEpi(entregas, hojeLocal());
    return resposta(avisos.length ? 'Avisos de EPI:' : 'Nenhum EPI vencendo nos próximos 30 dias.', avisos.map((a) => a.aviso));
  }
  const dele = entregas.filter((e) => e.colaborador_id === c.id);
  return resposta(dele.length ? `EPI em uso por ${c.nome}:` : `Não há EPI em uso registrado para ${c.nome}.`,
    dele.map((e) => `${e.equipamento}, CA ${e.ca_numero} válido até ${dataBr(e.ca_validade)}`
      + `${e.trocar_ate ? `, trocar até ${dataBr(e.trocar_ate)}` : ''}`));
}

async function documentos(c, pergunta) {
  const texto = ` ${normalizar(pergunta)} `;
  const tipo = Object.entries(TIPOS).find(([, t]) => texto.includes(` ${normalizar(t.rotulo)} `)
    || texto.includes(` ${normalizar(t.rotulo)}s `))?.[0] ?? null;
  const filtros = [];
  const valores = [];
  if (c) { filtros.push('colaborador_id = ?'); valores.push(c.id); }
  if (tipo) { filtros.push('tipo = ?'); valores.push(tipo); }
  if (!filtros.length) return resposta('Diga de quem ou qual tipo de documento você procura.');
  const [lista] = await db.execute(
    `SELECT caminho FROM documentos WHERE ${filtros.join(' AND ')} ORDER BY data_documento DESC, id DESC`,
    valores,
  );
  const alvo = [tipo ? TIPOS[tipo].rotulo : 'Documentos', c ? `de ${c.nome}` : null].filter(Boolean).join(' ');
  return resposta(lista.length ? `${alvo} (${lista.length}):` : `Não encontrei: ${alvo}.`, lista.map((d) => d.caminho));
}

async function ocorrencias(c) {
  const desde = somarAnos(hojeLocal(), -1);
  const [lista] = await db.execute(
    `SELECT tipo, SUM(dias) AS dias, SUM(horas) AS horas FROM ocorrencias
      WHERE colaborador_id = ? AND data >= ? GROUP BY tipo`,
    [c.id, desde],
  );
  const soma = Object.fromEntries(lista.map((l) => [l.tipo, l]));
  return resposta(`${c.nome}, ocorrências iniciadas desde ${dataBr(desde)}:`, [
    `Faltas: ${soma.falta?.dias ?? 0} dia(s)`,
    `Atestados: ${soma.atestado?.dias ?? 0} dia(s)`,
    `Afastamentos: ${soma.afastamento?.dias ?? 0} dia(s)`,
    `Horas extras: ${Number(soma.hora_extra?.horas ?? 0).toLocaleString('pt-BR')} h`,
  ]);
}

async function pagamentos() {
  const [lista] = await db.query('SELECT * FROM compromissos WHERE concluido_em IS NULL ORDER BY vencimento, id');
  const hoje = hojeLocal();
  return resposta(lista.length ? 'Pagamentos em aberto:' : 'Nenhum pagamento em aberto.',
    lista.map((p) => avisoDePagamento(p, hoje).aviso));
}

async function pessoas(filtros, contar) {
  const onde = [];
  const valores = [];
  for (const campo of ['vinculo', 'status', 'setor']) {
    if (filtros[campo]) { onde.push(`${campo} = ?`); valores.push(filtros[campo]); }
  }
  // Sem pedir desligados, eles ficam de fora
  if (!filtros.status) onde.push("status <> 'desligado'");
  const [lista] = await db.execute(
    `SELECT nome, matricula, setor FROM colaboradores WHERE ${onde.join(' AND ')} ORDER BY nome`,
    valores,
  );
  const descricao = [
    filtros.vinculo ? VINCULOS[filtros.vinculo] : null,
    filtros.status ? `situação ${STATUS[filtros.status]}` : 'sem contar desligados',
    filtros.setor ? `setor ${filtros.setor}` : null,
  ].filter(Boolean).join(', ');
  return resposta(`${lista.length} colaborador(es) (${descricao}).`,
    contar ? [] : lista.map((p) => `${p.nome} · matrícula ${p.matricula} · ${p.setor}`));
}

module.exports = { resposta, dados, ferias, epi, documentos, ocorrencias, pagamentos, pessoas };
