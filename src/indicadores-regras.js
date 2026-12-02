// Cálculo dos indicadores. Funções puras, sem banco.
const { somarDias } = require('./ferias-regras');

const AUSENCIAS = { falta: 'faltas', atestado: 'atestados', afastamento: 'afastamentos' };

const zerado = () => ({
  faltas: 0, atestados: 0, afastamentos: 0, horas_extras: 0,
  admissoes: 0, demissao: 0, pedido: 0, outro: 0,
});

function mesesEntre(de, ate) {
  const meses = [];
  let [ano, mes] = de.slice(0, 7).split('-').map(Number);
  for (;;) {
    const chave = `${ano}-${String(mes).padStart(2, '0')}`;
    if (chave > ate.slice(0, 7)) return meses;
    meses.push(chave);
    mes += 1;
    if (mes > 12) { mes = 1; ano += 1; }
  }
}

const noQuadro = (c, dia) => c.data_admissao <= dia && (!c.data_desligamento || c.data_desligamento > dia);

/**
 * Ausências contam em dias corridos, cada dia no seu mês e só dentro do período.
 * O setor usado é o setor atual do colaborador.
 */
function calcular({ colaboradores, ocorrencias, de, ate }) {
  const total = { ...zerado(), atestados_registros: 0, afastamentos_registros: 0 };
  const meses = new Map(mesesEntre(de, ate).map((m) => [m, zerado()]));
  const setores = new Map();
  const pessoas = new Map(colaboradores.map((c) => [c.id, c]));

  const somar = (setor, data, campo, quanto) => {
    if (!setores.has(setor)) setores.set(setor, zerado());
    for (const alvo of [total, meses.get(data.slice(0, 7)), setores.get(setor)]) alvo[campo] += quanto;
  };
  const dentro = (data) => data && data >= de && data <= ate;

  for (const o of ocorrencias) {
    const c = pessoas.get(o.colaborador_id);
    if (!c) continue;
    if (o.tipo === 'hora_extra') {
      if (dentro(o.data)) somar(c.setor, o.data, 'horas_extras', Number(o.horas));
      continue;
    }
    let contou = false;
    for (let i = 0; i < o.dias; i += 1) {
      const dia = somarDias(o.data, i);
      if (!dentro(dia)) continue;
      somar(c.setor, dia, AUSENCIAS[o.tipo], 1);
      contou = true;
    }
    if (contou && o.tipo !== 'falta') total[`${AUSENCIAS[o.tipo]}_registros`] += 1;
  }

  for (const c of colaboradores) {
    if (dentro(c.data_admissao)) somar(c.setor, c.data_admissao, 'admissoes', 1);
    if (dentro(c.data_desligamento)) somar(c.setor, c.data_desligamento, c.motivo_desligamento ?? 'outro', 1);
  }

  const quadroInicio = colaboradores.filter((c) => noQuadro(c, somarDias(de, -1))).length;
  const quadroFim = colaboradores.filter((c) => noQuadro(c, ate)).length;
  const desligamentos = total.demissao + total.pedido + total.outro;
  const quadroMedio = (quadroInicio + quadroFim) / 2;
  const arredondar = (l) => ({ ...l, horas_extras: Math.round(l.horas_extras * 100) / 100 });

  return {
    total: {
      ...arredondar(total),
      desligamentos,
      quadro_inicio: quadroInicio,
      quadro_fim: quadroFim,
      taxa_desligamento: quadroMedio ? Math.round((desligamentos / quadroMedio) * 1000) / 10 : null,
    },
    meses: [...meses].map(([mes, v]) => ({ mes, ...arredondar(v) })),
    setores: [...setores].map(([setor, v]) => ({ setor, ...arredondar(v) }))
      .sort((a, b) => a.setor.localeCompare(b.setor, 'pt-BR')),
  };
}

module.exports = { calcular, mesesEntre };
