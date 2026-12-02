import { api } from './api.js';
import { el, dataBr, selo } from './dom.js';
import { abrirFerias, iniciarFerias, listaDeAvisos } from './ferias.js';
import { abrirPagamento, iniciarPagamentos, listaDePagamentos } from './pagamentos.js';
import { abrirEpi, iniciarEpi, listaDeAvisosEpi, listaDeCas } from './epi.js';
import { carregarDocumentos, iniciarDocumentos } from './documentos.js';
import { carregarIndicadores, iniciarIndicadores } from './indicadores.js';
import { abrirOcorrencias, iniciarOcorrencias } from './ocorrencias.js';
import { carregarAssistente, iniciarAssistente } from './assistente.js';

const $ = (seletor) => document.querySelector(seletor);
const animar = window.gsap && !matchMedia('(prefers-reduced-motion: reduce)').matches;

const VINCULOS = { clt: 'CLT', terceirizado: 'Terceirizado', estagio: 'Estágio', pj: 'PJ', aprendiz: 'Aprendiz' };
const STATUS = { ativo: 'Ativo', ferias: 'Férias', afastado: 'Afastado', desligado: 'Desligado' };
const PERFIS = { rh: 'RH', admin: 'Administrador' };

const RECURSOS = {
  colaboradores: {
    titulo: 'Colaboradores',
    singular: 'colaborador',
    colunas: [
      ['Matrícula', (c) => c.matricula],
      ['Nome', (c) => c.nome],
      ['Cargo', (c) => c.cargo],
      ['Setor', (c) => c.setor],
      ['Vínculo', (c) => VINCULOS[c.vinculo]],
      ['Admissão', (c) => dataBr(c.data_admissao)],
      ['Situação', (c) => selo(c.status, STATUS[c.status])],
    ],
    campos: [
      { nome: 'matricula', rotulo: 'Matrícula', maxLength: 30 },
      { nome: 'nome', rotulo: 'Nome completo', maxLength: 120 },
      { nome: 'email', rotulo: 'E-mail (opcional)', type: 'email', maxLength: 160 },
      { nome: 'cargo', rotulo: 'Cargo', maxLength: 100 },
      { nome: 'setor', rotulo: 'Setor', maxLength: 100 },
      { nome: 'vinculo', rotulo: 'Vínculo', opcoes: VINCULOS },
      { nome: 'data_admissao', rotulo: 'Data de admissão', type: 'date' },
      { nome: 'status', rotulo: 'Situação', opcoes: STATUS },
      { nome: 'data_desligamento', rotulo: 'Data do desligamento', type: 'date' },
      { nome: 'motivo_desligamento', rotulo: 'Motivo do desligamento', opcoes: { '': 'Não informado', demissao: 'Demissão', pedido: 'Pedido de demissão', outro: 'Outro' } },
    ],
  },
  usuarios: {
    titulo: 'Equipe de RH',
    singular: 'usuário',
    colunas: [
      ['Nome', (u) => u.nome],
      ['E-mail', (u) => u.email],
      ['Perfil', (u) => PERFIS[u.perfil]],
      ['Acesso', (u) => selo(u.ativo ? 'ativo' : 'inativo', u.ativo ? 'Ativo' : 'Inativo')],
    ],
    campos: [
      { nome: 'nome', rotulo: 'Nome', maxLength: 120 },
      { nome: 'email', rotulo: 'E-mail', type: 'email', maxLength: 160 },
      { nome: 'senha', rotulo: 'Senha (mín. 8)', type: 'password', autocomplete: 'new-password' },
      { nome: 'perfil', rotulo: 'Perfil', opcoes: PERFIS },
      { nome: 'ativo', rotulo: 'Acesso', opcoes: { true: 'Ativo', false: 'Inativo' } },
    ],
  },
};

// Seções que não são tabelas de cadastro
const TITULOS = { visao: 'Visão geral', ferias: 'Férias', pagamentos: 'Pagamentos', epi: 'EPI', documentos: 'Documentos', indicadores: 'Indicadores', assistente: 'Assistente' };

// Mostra os primeiros avisos e diz quantos ficaram de fora
function resumir(alvo, itens, desenhar, onde) {
  const resto = itens.length - 5;
  $(alvo).replaceChildren(
    ...desenhar(itens.slice(0, 5)),
    ...(resto > 0 ? [el('p', { className: 'suave', textContent: `Mais ${resto} na seção ${onde}.` })] : []),
  );
}

let eu;
let secao = 'visao';
let pagina = 1;
let editando = null;
let pedido = 0; // descarta respostas antigas quando o usuário troca de tela ou digita rápido

async function carregar() {
  const atual = ++pedido;
  $('#aviso').textContent = '';
  try {
    if (secao === 'visao') {
      const [resumo, ferias, pagamentos, epis] = await Promise.all(
        ['/colaboradores/resumo', '/ferias', '/compromissos', '/epis/avisos'].map((rota) => api(rota)),
      );
      if (atual !== pedido) return;
      desenharResumo(resumo);
      // Na visão geral entram só os atrasados e os dos próximos 7 dias
      const urgentes = pagamentos.filter((p) => ['atrasado', 'hoje', 'semana'].includes(p.situacao));
      resumir('#pagamentos-resumo', urgentes, listaDePagamentos, 'Pagamentos');
      resumir('#epi-resumo', epis, listaDeAvisosEpi, 'EPI');
      resumir('#avisos-resumo', ferias, listaDeAvisos, 'Férias');
      return;
    }
    if (secao === 'assistente') {
      await carregarAssistente();
      return;
    }
    if (secao === 'indicadores') {
      await carregarIndicadores();
      return;
    }
    if (secao === 'documentos') {
      await carregarDocumentos();
      return;
    }
    if (secao === 'pagamentos') {
      const pagamentos = await api('/compromissos');
      if (atual === pedido) $('#lista-pagamentos').replaceChildren(...listaDePagamentos(pagamentos));
      return;
    }
    if (secao === 'epi') {
      const [avisos, cas] = await Promise.all([api('/epis/avisos'), api('/epis/cas')]);
      if (atual !== pedido) return;
      $('#avisos-epi').replaceChildren(...listaDeAvisosEpi(avisos));
      $('#lista-cas').replaceChildren(...listaDeCas(cas));
      return;
    }
    if (secao === 'ferias') {
      const avisos = await api('/ferias');
      if (atual === pedido) $('#avisos-ferias').replaceChildren(...listaDeAvisos(avisos));
      return;
    }
    if (secao === 'usuarios') {
      const lista = await api('/usuarios');
      if (atual === pedido) desenharTabela(lista);
      return;
    }
    const query = new URLSearchParams({ busca: $('#busca').value, status: $('#filtro-status').value, pagina });
    const dados = await api(`/colaboradores?${query}`);
    if (atual !== pedido) return;
    if (pagina > dados.paginas) {
      pagina = dados.paginas;
      await carregar();
      return;
    }
    desenharTabela(dados.itens);
    $('#pagina-info').textContent = `Página ${dados.pagina} de ${dados.paginas} · ${dados.total} registro(s)`;
    $('#anterior').disabled = dados.pagina <= 1;
    $('#proxima').disabled = dados.pagina >= dados.paginas;
  } catch (erro) {
    if (atual === pedido) $('#aviso').textContent = erro.message;
  }
}

function desenharResumo({ porStatus, porSetor }) {
  const totais = Object.fromEntries(porStatus.map((l) => [l.status, l.total]));
  const rotulos = { ativo: 'Ativos', ferias: 'Em férias', afastado: 'Afastados', desligado: 'Desligados' };
  $('#indicadores').replaceChildren(
    ...Object.entries(rotulos).map(([chave, rotulo]) =>
      el('div', { className: 'indicador superficie' },
        el('strong', { textContent: totais[chave] ?? 0 }),
        el('span', { textContent: rotulo }))),
  );

  const maior = Math.max(1, ...porSetor.map((s) => s.total));
  const barras = porSetor.map((s) => {
    const preenchimento = el('i');
    preenchimento.style.width = `${(s.total / maior) * 100}%`;
    return el('div', { className: 'barra' },
      el('span', { textContent: s.setor }),
      el('div', { className: 'trilho' }, preenchimento),
      el('strong', { textContent: s.total }));
  });
  $('#setores').replaceChildren(
    ...(barras.length ? barras : [el('p', { className: 'suave', textContent: 'Nenhum colaborador cadastrado ainda.' })]),
  );
  if (animar && barras.length) gsap.from('.trilho i', { width: 0, duration: 0.8, stagger: 0.06, ease: 'power2.out' });
}

function desenharTabela(itens) {
  const { colunas } = RECURSOS[secao];
  $('#tab-cabeca').replaceChildren(
    el('tr', {}, ...colunas.map(([titulo]) => el('th', { textContent: titulo })), el('th', { ariaLabel: 'Ações' })),
  );
  const linhas = itens.map((item) => {
    const botoes = el('div', {},
      el('button', { type: 'button', className: 'botao secundario pequeno', textContent: 'Editar', onclick: () => abrirDialogo(item) }));
    if (secao === 'colaboradores' && ['clt', 'aprendiz'].includes(item.vinculo) && item.status !== 'desligado') {
      botoes.prepend(el('button', { type: 'button', className: 'botao secundario pequeno', textContent: 'Férias', onclick: () => abrirFerias(item.id) }));
    }
    if (secao === 'colaboradores' && item.status !== 'desligado') {
      botoes.prepend(el('button', { type: 'button', className: 'botao secundario pequeno', textContent: 'EPI', onclick: () => abrirEpi(item.id) }));
    }
    if (secao === 'colaboradores') {
      botoes.prepend(el('button', { type: 'button', className: 'botao secundario pequeno', textContent: 'Ocorrências', onclick: () => abrirOcorrencias(item.id) }));
    }
    if (!(secao === 'usuarios' && item.id === eu.id)) {
      botoes.append(el('button', { type: 'button', className: 'botao perigo pequeno', textContent: 'Excluir', onclick: () => excluir(item) }));
    }
    return el('tr', {},
      ...colunas.map(([, valor]) => el('td', {}, valor(item))),
      el('td', { className: 'acoes-linha' }, botoes));
  });
  if (!linhas.length) {
    linhas.push(el('tr', {}, el('td', { colSpan: colunas.length + 1, className: 'suave', textContent: 'Nenhum registro encontrado.' })));
  }
  $('#tab-corpo').replaceChildren(...linhas);
}

function abrirSecao(nova) {
  secao = nova;
  pagina = 1;
  const lista = nova in RECURSOS;
  document.querySelectorAll('.menu button').forEach((b) => {
    if (b.dataset.secao === nova) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  });
  $('#titulo').textContent = RECURSOS[nova]?.titulo ?? TITULOS[nova];
  $('#sec-visao').hidden = nova !== 'visao';
  $('#sec-ferias').hidden = nova !== 'ferias';
  $('#sec-pagamentos').hidden = nova !== 'pagamentos';
  $('#sec-epi').hidden = nova !== 'epi';
  $('#sec-documentos').hidden = nova !== 'documentos';
  $('#sec-indicadores').hidden = nova !== 'indicadores';
  $('#sec-assistente').hidden = nova !== 'assistente';
  $('#sec-lista').hidden = !lista;
  $('#filtros').hidden = nova !== 'colaboradores';
  $('#paginacao').hidden = nova !== 'colaboradores';
  $('#novo').hidden = !lista && nova !== 'pagamentos';
  $('#novo').textContent = lista ? `Novo ${RECURSOS[nova].singular}` : 'Novo pagamento';
  $('#tab-cabeca').replaceChildren();
  $('#tab-corpo').replaceChildren();
  if (animar) gsap.fromTo('main.conteudo', { opacity: 0, y: 12 }, { opacity: 1, y: 0, duration: 0.35, overwrite: true, clearProps: 'opacity,transform' });
  carregar();
}

function abrirDialogo(item = null) {
  const recurso = RECURSOS[secao];
  editando = item;
  $('#dialogo-titulo').textContent = `${item ? 'Editar' : 'Novo'} ${recurso.singular}`;
  $('#form-registro .mensagem').textContent = '';

  $('#campos').replaceChildren(...recurso.campos.map(({ nome, rotulo, opcoes, ...props }) => {
    const controle = opcoes
      ? el('select', { name: nome }, ...Object.entries(opcoes).map(([value, texto]) => el('option', { value, textContent: texto })))
      : el('input', { name: nome, ...props });
    if (item && nome !== 'senha') {
      controle.value = nome === 'ativo' ? String(Boolean(item[nome])) : (item[nome] ?? '');
    }
    if (item && nome === 'senha') controle.placeholder = 'Deixe vazio para manter';
    return el('label', {}, rotulo, controle, el('span', { className: 'erro-campo' }));
  }));

  const status = $('#campos [name="status"]');
  if (status) {
    const campos = ['data_desligamento', 'motivo_desligamento'].map((n) => $(`#campos [name="${n}"]`).closest('label'));
    const alternar = () => campos.forEach((campo) => { campo.hidden = status.value !== 'desligado'; });
    status.onchange = alternar;
    alternar();
  }
  $('#dialogo').showModal();
}

async function salvar(evento) {
  evento.preventDefault();
  const form = evento.target;
  const recurso = secao;
  const corpo = Object.fromEntries(new FormData(form));
  if ('ativo' in corpo) corpo.ativo = corpo.ativo === 'true';

  const botao = form.querySelector('[type="submit"]');
  botao.disabled = true;
  form.querySelector('.mensagem').textContent = '';
  form.querySelectorAll('.erro-campo').forEach((e) => { e.textContent = ''; });
  form.querySelectorAll('[aria-invalid]').forEach((e) => e.removeAttribute('aria-invalid'));

  try {
    await api(`/${recurso}${editando ? `/${editando.id}` : ''}`, { metodo: editando ? 'PUT' : 'POST', corpo });
    $('#dialogo').close();
    carregar();
  } catch (erro) {
    form.querySelector('.mensagem').textContent = erro.message;
    for (const [nome, texto] of Object.entries(erro.campos ?? {})) {
      const controle = form.elements[nome];
      if (!controle) continue;
      controle.setAttribute('aria-invalid', 'true');
      controle.closest('label').querySelector('.erro-campo').textContent = texto;
    }
  } finally {
    botao.disabled = false;
  }
}

async function excluir(item) {
  const junto = secao === 'colaboradores' ? ' Férias, EPI e ocorrências vão junto, e saem dos indicadores. Para quem saiu da empresa, prefira a situação Desligado.' : '';
  if (!confirm(`Excluir "${item.nome}" definitivamente?${junto} Essa ação não pode ser desfeita.`)) return;
  try {
    await api(`/${secao}/${item.id}`, { metodo: 'DELETE' });
    carregar();
  } catch (erro) {
    $('#aviso').textContent = erro.message;
  }
}

let espera;
$('#busca').addEventListener('input', () => {
  clearTimeout(espera);
  espera = setTimeout(() => { pagina = 1; carregar(); }, 300);
});
$('#filtro-status').addEventListener('change', () => { pagina = 1; carregar(); });
$('#anterior').addEventListener('click', () => { pagina -= 1; carregar(); });
$('#proxima').addEventListener('click', () => { pagina += 1; carregar(); });
$('#novo').addEventListener('click', () => (secao === 'pagamentos' ? abrirPagamento() : abrirDialogo()));
$('#cancelar').addEventListener('click', () => $('#dialogo').close());
$('#form-registro').addEventListener('submit', salvar);
document.querySelectorAll('.menu button').forEach((b) => b.addEventListener('click', () => abrirSecao(b.dataset.secao)));
$('#sair').addEventListener('click', async () => {
  try {
    await api('/auth/logout', { metodo: 'POST' });
    location.replace('/login');
  } catch (erro) {
    $('#aviso').textContent = erro.message;
  }
});

iniciarFerias(carregar);
iniciarPagamentos(carregar);
iniciarEpi(carregar);
iniciarDocumentos(carregar);
iniciarIndicadores(carregar);
iniciarOcorrencias(carregar);
iniciarAssistente();
eu = await api('/auth/eu');
$('#quem-nome').textContent = eu.nome;
$('#quem-perfil').textContent = PERFIS[eu.perfil];
$('.menu [data-secao="usuarios"]').hidden = eu.perfil !== 'admin';
$('#painel').hidden = false;
abrirSecao('visao');
