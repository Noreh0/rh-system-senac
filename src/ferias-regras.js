// Regras de férias da CLT (arts. 130, 134, 137 e 143). Funções puras, sem banco.
// Datas são textos 'AAAA-MM-DD'; as contas usam UTC para não sofrer com fuso.
//
// Ainda não considera: redução por faltas (art. 130), perda do período por
// afastamento longo (art. 133) nem feriados na data de início (art. 134, §3º).

const DIAS_POR_PERIODO = 30;
const MAX_ABONO = 10;
const MAX_PARCELAS = 3;
const ANTECEDENCIA_URGENTE = 60; // dias antes do limite para começar
const ANTECEDENCIA_COMPLETAR = 60; // dias antes de completar o período aquisitivo
const PRAZO_AVISO = 30; // aviso ao empregado (art. 135)

// Estagiário tem recesso por outra lei; PJ não tem; terceirizado é com a prestadora.
const VINCULOS_COM_FERIAS = ['clt', 'aprendiz'];

const paraData = (iso) => new Date(`${iso}T00:00:00Z`);
const paraIso = (data) => data.toISOString().slice(0, 10);

function somarDias(iso, dias) {
  const d = paraData(iso);
  d.setUTCDate(d.getUTCDate() + dias);
  return paraIso(d);
}

function somarAnos(iso, anos) {
  const [a, m, d] = iso.split('-').map(Number);
  const data = new Date(Date.UTC(a + anos, m - 1, d));
  // 29/02 em ano comum vira 28/02
  if (data.getUTCMonth() !== m - 1) data.setUTCDate(0);
  return paraIso(data);
}

const diasEntre = (de, ate) => Math.round((paraData(ate) - paraData(de)) / 86400000);

function hojeLocal(agora = new Date()) {
  const dois = (n) => String(n).padStart(2, '0');
  return `${agora.getFullYear()}-${dois(agora.getMonth() + 1)}-${dois(agora.getDate())}`;
}

const fimDaParcela = (r) => somarDias(r.data_inicio, r.dias - 1);

function situacaoDoPeriodo(p, hoje) {
  if (p.saldo <= 0) {
    const emAberto = p.registros.filter((r) => r.data_inicio && fimDaParcela(r) >= hoje);
    if (emAberto.some((r) => fimDaParcela(r) > p.concessivo_fim)) return 'fora_do_prazo';
    return emAberto.length ? 'programado' : 'quitado';
  }
  if (hoje <= p.aquisitivo_fim) {
    return diasEntre(hoje, p.aquisitivo_fim) <= ANTECEDENCIA_COMPLETAR ? 'a_completar' : 'em_aquisicao';
  }
  if (hoje > p.concessivo_fim) return 'vencida';
  return diasEntre(hoje, p.limite_inicio) <= ANTECEDENCIA_URGENTE ? 'urgente' : 'a_programar';
}

/** Todos os períodos aquisitivos já iniciados, do mais antigo ao atual. */
function calcularPeriodos(admissao, registros, hoje) {
  const periodos = [];
  for (let numero = 1; somarAnos(admissao, numero - 1) <= hoje; numero += 1) {
    const doPeriodo = registros.filter((r) => r.periodo === numero);
    const saldo = DIAS_POR_PERIODO - doPeriodo.reduce((s, r) => s + r.dias + r.abono_dias, 0);
    const concessivoFim = somarDias(somarAnos(admissao, numero + 1), -1);
    const limiteInicio = somarDias(concessivoFim, 1 - Math.max(saldo, 1));
    const p = {
      numero,
      aquisitivo_inicio: somarAnos(admissao, numero - 1),
      aquisitivo_fim: somarDias(somarAnos(admissao, numero), -1),
      concessivo_fim: concessivoFim,
      limite_inicio: limiteInicio, // último dia para começar e ainda caber no prazo
      aviso_ate: somarDias(limiteInicio, -PRAZO_AVISO),
      saldo,
      registros: doPeriodo,
    };
    p.situacao = situacaoDoPeriodo(p, hoje);
    periodos.push(p);
  }
  return periodos;
}

/**
 * Confere se um novo lançamento é permitido.
 * Devolve { erros } ou { registro } pronto para gravar.
 * Sem data_inicio, significa "já quitado antes do sistema".
 */
function conferirLancamento(periodo, todosRegistros, pedido, hoje) {
  const erro = (campo, texto) => ({ erros: { [campo]: texto } });
  if (periodo.saldo <= 0) return erro('periodo', 'Este período não tem saldo.');

  if (!pedido.data_inicio) {
    if (hoje <= periodo.aquisitivo_fim) return erro('periodo', 'Período ainda não completado.');
    return { registro: { periodo: periodo.numero, data_inicio: null, dias: periodo.saldo, abono_dias: 0 } };
  }

  const { data_inicio: inicio, dias, abono_dias: abono = 0 } = pedido;
  if (inicio <= periodo.aquisitivo_fim) return erro('data_inicio', 'Só pode começar após completar o período.');
  if (!Number.isInteger(dias) || dias < 5 || dias > DIAS_POR_PERIODO) return erro('dias', 'Mínimo de 5 e máximo de 30 dias.');
  const abonoUsado = periodo.registros.reduce((s, r) => s + r.abono_dias, 0);
  if (!Number.isInteger(abono) || abono < 0 || abonoUsado + abono > MAX_ABONO) {
    return erro('abono_dias', 'O abono é de no máximo 10 dias por período.');
  }
  if (dias + abono > periodo.saldo) return erro('dias', `Saldo disponível: ${periodo.saldo} dias.`);

  const parcelas = periodo.registros.filter((r) => r.data_inicio);
  if (parcelas.length >= MAX_PARCELAS) return erro('periodo', 'Limite de 3 parcelas por período.');
  const resto = periodo.saldo - dias - abono;
  const parcelasLivres = MAX_PARCELAS - parcelas.length - 1;
  if (resto > 0 && (resto < 5 || parcelasLivres === 0)) {
    return erro('dias', `Sobrariam ${resto} dias que não poderiam ser usados.`);
  }
  const temParcelaLonga = dias >= 14 || parcelas.some((r) => r.dias >= 14);
  if (!temParcelaLonga && resto < 14) return erro('dias', 'Uma das parcelas precisa ter pelo menos 14 dias.');

  const fim = somarDias(inicio, dias - 1);
  const conflito = todosRegistros.some((r) => r.data_inicio && inicio <= fimDaParcela(r) && fim >= r.data_inicio);
  if (conflito) return erro('data_inicio', 'Coincide com outras férias já lançadas.');

  return { registro: { periodo: periodo.numero, data_inicio: inicio, dias, abono_dias: abono } };
}

const dataBr = (iso) => iso.split('-').reverse().join('/');

const PRIORIDADE = { vencida: 0, fora_do_prazo: 1, urgente: 2, a_programar: 3, a_completar: 4 };

function tituloDoAviso(nome, p, hoje) {
  switch (p.situacao) {
    case 'vencida':
      return `Férias de ${nome} vencidas desde ${dataBr(somarDias(p.concessivo_fim, 1))}`;
    case 'fora_do_prazo':
      return `Férias de ${nome} programadas além do prazo de ${dataBr(p.concessivo_fim)}`;
    case 'urgente':
      return hoje > p.limite_inicio
        ? `Férias de ${nome} já não cabem no prazo de ${dataBr(p.concessivo_fim)}`
        : `Urgente: férias de ${nome} precisam começar até ${dataBr(p.limite_inicio)}`;
    case 'a_programar':
      return `Programar férias de ${nome} até ${dataBr(p.limite_inicio)}`;
    default:
      return `${nome} completa o período aquisitivo em ${dataBr(p.aquisitivo_fim)}`;
  }
}

/** Avisos de uma lista de colaboradores, do mais urgente ao menos urgente. */
function montarAvisos(colaboradores, registros, hoje) {
  const porPessoa = Map.groupBy(registros, (r) => r.colaborador_id);
  return colaboradores
    .flatMap((c) =>
      calcularPeriodos(c.data_admissao, porPessoa.get(c.id) ?? [], hoje)
        .filter((p) => p.situacao in PRIORIDADE)
        .map(({ registros: _, ...p }) => ({
          ...p,
          colaborador_id: c.id,
          nome: c.nome,
          matricula: c.matricula,
          setor: c.setor,
          titulo: tituloDoAviso(c.nome, p, hoje),
        })))
    .sort((a, b) => PRIORIDADE[a.situacao] - PRIORIDADE[b.situacao]
      || a.limite_inicio.localeCompare(b.limite_inicio));
}

module.exports = {
  VINCULOS_COM_FERIAS,
  somarDias,
  somarAnos,
  hojeLocal,
  calcularPeriodos,
  conferirLancamento,
  montarAvisos,
};
