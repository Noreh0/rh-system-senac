// Regras de vencimentos (pagamentos e EPI). Funções puras, sem banco.
const { somarDias } = require('./ferias-regras');

const diasAte = (hoje, data) => Math.round((Date.parse(data) - Date.parse(hoje)) / 86400000);
const dataBr = (iso) => iso.split('-').reverse().join('/');

/** Próximo mês no mesmo dia; dia 31 cai no último dia dos meses menores. */
function proximoMes(vencimento, diaMes) {
  const [ano, mes] = vencimento.split('-').map(Number);
  // dia 0 do mês seguinte ao próximo = último dia do próximo mês
  const ultimo = new Date(Date.UTC(ano, mes + 1, 0)).getUTCDate();
  return new Date(Date.UTC(ano, mes, Math.min(diaMes, ultimo))).toISOString().slice(0, 10);
}

/** atrasado | hoje | semana (até 7 dias) | proximo (até 30) | futuro */
function urgencia(data, hoje) {
  const dias = diasAte(hoje, data);
  if (dias < 0) return 'atrasado';
  if (dias === 0) return 'hoje';
  if (dias <= 7) return 'semana';
  return dias <= 30 ? 'proximo' : 'futuro';
}

function emDias(data, hoje) {
  const dias = diasAte(hoje, data);
  if (dias === 0) return 'hoje';
  if (dias === 1) return 'amanhã';
  if (dias > 1) return `em ${dias} dias`;
  return dias === -1 ? 'ontem' : `há ${-dias} dias`;
}

function avisoDePagamento(c, hoje) {
  const situacao = urgencia(c.vencimento, hoje);
  const verbo = situacao === 'atrasado' ? 'venceu' : 'vence';
  const diaSemana = new Date(`${c.vencimento}T00:00:00Z`).getUTCDay();
  let observacao = null;
  // Feriados não são considerados
  if (diaSemana === 0 || diaSemana === 6) {
    observacao = `Cai no ${diaSemana === 0 ? 'domingo' : 'sábado'}: confira se precisa antecipar.`;
  }
  return {
    ...c,
    situacao,
    observacao,
    aviso: `${situacao === 'hoje' ? 'Urgente: ' : ''}${c.titulo} ${verbo} ${emDias(c.vencimento, hoje)} (${dataBr(c.vencimento)})`,
  };
}

/**
 * Avisos de EPI para entregas em uso: validade do CA e data de troca,
 * quando vencidas ou a menos de 30 dias.
 */
function avisosDeEpi(entregas, hoje) {
  const limite = somarDias(hoje, 30);
  const avisos = [];
  for (const e of entregas) {
    const base = {
      entrega_id: e.id, colaborador_id: e.colaborador_id, nome: e.nome,
      ca: e.ca_numero, equipamento: e.equipamento,
    };
    const juntar = (tipo, data, texto) => {
      if (data && data <= limite) avisos.push({ ...base, tipo, data, situacao: urgencia(data, hoje), aviso: texto });
    };
    if (e.trocar_ate) {
      const verbo = e.trocar_ate < hoje ? 'deveria ter sido trocado' : 'precisa ser trocado';
      juntar('troca', e.trocar_ate, `${e.equipamento} de ${e.nome} ${verbo} ${emDias(e.trocar_ate, hoje)}`);
    }
    const verboCa = e.ca_validade < hoje ? 'venceu' : 'vence';
    juntar('ca', e.ca_validade, `CA ${e.ca_numero} (${e.equipamento}, ${e.nome}) ${verboCa} ${emDias(e.ca_validade, hoje)}`);
  }
  return avisos.sort((a, b) => a.data.localeCompare(b.data));
}

module.exports = { proximoMes, urgencia, avisoDePagamento, avisosDeEpi };
