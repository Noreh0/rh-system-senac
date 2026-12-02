// Painel de indicadores: blocos de números, gráficos em HTML e tabelas.
import { api } from './api.js';
import { el } from './dom.js';

const $ = (s) => document.querySelector(s);
const numero = (v) => Number(v).toLocaleString('pt-BR', { maximumFractionDigits: 2 });
const nomeDoMes = (m) => `${['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'][Number(m.slice(5)) - 1]}/${m.slice(2, 4)}`;
const ausencias = (l) => l.faltas + l.atestados + l.afastamentos;
const desligamentos = (l) => l.demissao + l.pedido + l.outro;

// Cores validadas para o fundo escuro (ver painel.css); a ordem é fixa.
const SERIES_DESLIGAMENTO = [
  { campo: 'demissao', rotulo: 'Demissão', classe: 'serie-1' },
  { campo: 'pedido', rotulo: 'Pedido de demissão', classe: 'serie-2' },
  { campo: 'outro', rotulo: 'Outro ou não informado', classe: 'serie-outro' },
];

const COLUNAS_TABELA = [
  ['faltas', 'Faltas (dias)'], ['atestados', 'Atestados (dias)'], ['afastamentos', 'Afastamentos (dias)'],
  ['horas_extras', 'Horas extras'], ['admissoes', 'Admissões'], ['demissao', 'Demissões'],
  ['pedido', 'Pedidos de demissão'], ['outro', 'Outros desligamentos'],
];

let dados = null;

/** Mostra o detalhe ao passar o mouse ou focar com o teclado. */
function comDica(alvo, texto) {
  const dica = $('#dica');
  const mostrar = () => {
    dica.textContent = texto;
    dica.hidden = false;
    const caixa = alvo.getBoundingClientRect();
    const largura = dica.offsetWidth;
    dica.style.left = `${Math.max(8, Math.min(caixa.left + caixa.width / 2 - largura / 2, window.innerWidth - largura - 8))}px`;
    dica.style.top = `${Math.max(8, caixa.top - dica.offsetHeight - 8)}px`;
  };
  const esconder = () => { dica.hidden = true; };
  alvo.tabIndex = 0;
  alvo.ariaLabel = texto;
  alvo.addEventListener('pointerenter', mostrar);
  alvo.addEventListener('focus', mostrar);
  alvo.addEventListener('pointerleave', esconder);
  alvo.addEventListener('blur', esconder);
  return alvo;
}

const cartao = (titulo, ...conteudo) => el('article', { className: 'grafico superficie' }, el('h3', { textContent: titulo }), ...conteudo);
const vazio = () => el('p', { className: 'suave', textContent: 'Sem registros no período.' });

function barrasPorSetor(setores, valorDe, dicaDe, series = null) {
  const linhas = setores.filter((s) => valorDe(s) > 0).sort((a, b) => valorDe(b) - valorDe(a));
  if (!linhas.length) return vazio();
  const maior = Math.max(...linhas.map(valorDe));

  return el('div', { className: 'barras-h' }, ...linhas.map((s) => {
    const pilha = el('div', { className: 'pilha' });
    pilha.style.width = `${(valorDe(s) / maior) * 100}%`;
    for (const serie of series ?? [{ campo: null, classe: 'serie-1' }]) {
      const valor = serie.campo ? s[serie.campo] : valorDe(s);
      if (!valor) continue;
      const parte = el('i', { className: serie.classe });
      // com uma série só, a parte ocupa a barra toda (flex-grow < 1 não preencheria)
      parte.style.flexGrow = series ? valor : 1;
      pilha.append(parte);
    }
    return comDica(el('div', { className: 'linha-barra' },
      el('span', { textContent: s.setor }),
      el('div', {}, pilha),
      el('strong', { textContent: numero(valorDe(s)) })), `${s.setor}: ${dicaDe(s)}`);
  }));
}

function colunasPorMes(meses, titulo, valorDe) {
  const maior = Math.max(...meses.map(valorDe));
  if (!maior) return cartao(titulo, vazio());
  const salto = Math.ceil(meses.length / 6); // rótulos que cabem
  const posicaoDoMaior = meses.findIndex((m) => valorDe(m) === maior);

  return cartao(titulo, el('div', { className: 'colunas' }, ...meses.map((m, i) => {
    const barra = el('i', { className: 'serie-1' });
    // 1.2rem fica reservado para o rótulo do maior valor, sem distorcer a proporção
    barra.style.height = `calc((100% - 1.2rem) * ${valorDe(m) / maior})`;
    return comDica(el('div', { className: 'coluna' },
      el('div', { className: 'area' },
        el('b', { textContent: i === posicaoDoMaior ? numero(maior) : '' }),
        barra),
      el('span', { textContent: i % salto === 0 ? nomeDoMes(m.mes) : '' })),
    `${nomeDoMes(m.mes)}: ${numero(valorDe(m))}`);
  })));
}

function tabela(titulo, primeira, linhas, nomeDe) {
  return el('details', { className: 'superficie tabela-indicador' },
    el('summary', { textContent: titulo }),
    el('div', { className: 'tabela-caixa' },
      el('table', {},
        el('thead', {}, el('tr', {}, el('th', { textContent: primeira }), ...COLUNAS_TABELA.map(([, t]) => el('th', { textContent: t })))),
        el('tbody', {}, ...linhas.map((l) =>
          el('tr', {}, el('td', { textContent: nomeDe(l) }), ...COLUNAS_TABELA.map(([c]) => el('td', { textContent: numero(l[c]) }))))))));
}

function desenhar() {
  const { total: t, meses, setores } = dados;
  const blocos = [
    ['Faltas', numero(t.faltas), 'dias'],
    ['Atestados', numero(t.atestados), `dias, em ${t.atestados_registros} atestado(s)`],
    ['Afastamentos', numero(t.afastamentos), `dias, em ${t.afastamentos_registros} afastamento(s)`],
    ['Horas extras', numero(t.horas_extras), 'horas'],
    ['Desligamentos', numero(t.desligamentos), `${t.demissao} demissão · ${t.pedido} a pedido`],
    ['Taxa de desligamento', t.taxa_desligamento === null ? '—' : `${numero(t.taxa_desligamento)}%`, `sobre o quadro médio (${t.quadro_inicio} → ${t.quadro_fim})`],
  ];
  $('#kpis').replaceChildren(...blocos.map(([rotulo, valor, nota]) =>
    el('div', { className: 'indicador superficie' },
      el('span', { textContent: rotulo }), el('strong', { textContent: valor }), el('span', { textContent: nota }))));

  const legenda = el('ul', { className: 'legenda' }, ...SERIES_DESLIGAMENTO.map((s) =>
    el('li', {}, el('i', { className: s.classe }), s.rotulo)));

  $('#graficos-setor').replaceChildren(
    cartao('Horas extras por setor', barrasPorSetor(setores, (s) => s.horas_extras, (s) => `${numero(s.horas_extras)} horas`)),
    cartao('Desligamentos por setor', legenda, barrasPorSetor(setores, desligamentos,
      (s) => SERIES_DESLIGAMENTO.map((x) => `${x.rotulo} ${s[x.campo]}`).join(', '), SERIES_DESLIGAMENTO)),
    cartao('Dias de ausência por setor', barrasPorSetor(setores, ausencias,
      (s) => `${s.faltas} de falta, ${s.atestados} de atestado, ${s.afastamentos} de afastamento`)),
  );
  $('#graficos-mes').replaceChildren(
    colunasPorMes(meses, 'Faltas (dias)', (m) => m.faltas),
    colunasPorMes(meses, 'Atestados (dias)', (m) => m.atestados),
    colunasPorMes(meses, 'Afastamentos (dias)', (m) => m.afastamentos),
    colunasPorMes(meses, 'Horas extras', (m) => m.horas_extras),
    colunasPorMes(meses, 'Desligamentos', desligamentos),
    colunasPorMes(meses, 'Admissões', (m) => m.admissoes),
  );
  $('#tabelas-indicadores').replaceChildren(
    tabela('Tabela por setor', 'Setor', setores, (l) => l.setor),
    tabela('Tabela por mês', 'Mês', meses, (l) => nomeDoMes(l.mes)),
  );
}

export async function carregarIndicadores() {
  const parametros = new URLSearchParams();
  const de = $('#ind-de').value;
  const ate = $('#ind-ate').value;
  if (de) parametros.set('de', `${de}-01`);
  if (ate) {
    const [ano, mes] = ate.split('-').map(Number);
    parametros.set('ate', `${ate}-${new Date(Date.UTC(ano, mes, 0)).getUTCDate()}`);
  }
  if ($('#ind-setor').value) parametros.set('setor', $('#ind-setor').value);

  dados = await api(`/indicadores?${parametros}`);
  $('#ind-de').value = dados.de.slice(0, 7);
  $('#ind-ate').value = dados.ate.slice(0, 7);
  const escolhido = $('#ind-setor').value;
  $('#ind-setor').replaceChildren(
    el('option', { value: '', textContent: 'Todos os setores' }),
    ...dados.setoresDisponiveis.map((s) => el('option', { value: s, textContent: s })),
  );
  $('#ind-setor').value = escolhido;
  $('#ind-periodo').textContent = `Período: ${nomeDoMes(dados.de.slice(0, 7))} a ${nomeDoMes(dados.ate.slice(0, 7))}${escolhido ? ` · ${escolhido}` : ''}`;
  desenhar();
}

/** CSV para o Excel em português. Textos que parecem fórmula são neutralizados. */
function montarCsv() {
  const celula = (v) => {
    if (typeof v === 'number') return String(v).replace('.', ',');
    const texto = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
    return `"${texto.replaceAll('"', '""')}"`;
  };
  const bloco = (primeira, linhas, nomeDe) => [
    [primeira, ...COLUNAS_TABELA.map(([, t]) => t)].map(celula).join(';'),
    ...linhas.map((l) => [nomeDe(l), ...COLUNAS_TABELA.map(([c]) => l[c])].map(celula).join(';')),
  ];
  return [
    ...bloco('Setor', dados.setores, (l) => l.setor),
    '',
    ...bloco('Mês', dados.meses, (l) => nomeDoMes(l.mes)),
  ].join('\r\n');
}

export function iniciarIndicadores(recarregar) {
  for (const id of ['#ind-de', '#ind-ate', '#ind-setor']) $(id).addEventListener('change', () => recarregar());
  $('#ind-imprimir').addEventListener('click', () => {
    document.querySelectorAll('.tabela-indicador').forEach((d) => { d.open = true; });
    window.print();
  });
  $('#ind-csv').addEventListener('click', () => {
    if (!dados) return;
    const url = URL.createObjectURL(new Blob(['﻿', montarCsv()], { type: 'text/csv;charset=utf-8' }));
    el('a', { href: url, download: `indicadores_${dados.de}_${dados.ate}.csv` }).click();
    URL.revokeObjectURL(url);
  });
}
