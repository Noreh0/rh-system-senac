import { api } from './api.js';
import { el, dataBr, selo } from './dom.js';

const $ = (s) => document.querySelector(s);
let colaboradorId;
let cas = [];
let aoMudar = () => {};

const botao = (texto, classe, onclick) =>
  el('button', { type: 'button', className: `botao ${classe} pequeno`, textContent: texto, onclick });
const mensagemDe = (erro) => Object.values(erro.campos ?? {}).join(' ') || erro.message;

export function listaDeAvisosEpi(avisos) {
  if (!avisos.length) return [el('p', { className: 'suave', textContent: 'Nenhum aviso de EPI nos próximos 30 dias.' })];
  return avisos.map((a) =>
    el('div', { className: `aviso-ferias ${a.situacao}` },
      el('div', {},
        el('strong', { textContent: a.aviso }),
        el('span', { className: 'suave', textContent: `${a.tipo === 'ca' ? 'Validade do CA' : 'Troca'}: ${dataBr(a.data)}` })),
      selo(a.situacao === 'atrasado' ? 'desligado' : 'afastado', a.situacao === 'atrasado' ? 'Vencido' : 'A vencer'),
      botao('Abrir ficha', 'secundario', () => abrirEpi(a.colaborador_id))));
}

export function listaDeCas(lista) {
  if (!lista.length) return [el('p', { className: 'suave', textContent: 'Nenhum CA cadastrado ainda.' })];
  return lista.map((ca) => {
    const validade = el('input', { type: 'date', value: ca.validade, ariaLabel: `Validade do CA ${ca.numero}` });
    return el('div', { className: 'aviso-ferias' },
      el('div', {}, el('strong', { textContent: `CA ${ca.numero}` }), el('span', { className: 'suave', textContent: ca.equipamento })),
      validade,
      botao('Atualizar validade', 'secundario', async () => {
        $('#aviso').textContent = '';
        try {
          await api(`/epis/cas/${ca.id}`, { metodo: 'PUT', corpo: { equipamento: ca.equipamento, validade: validade.value } });
          aoMudar();
        } catch (erro) {
          $('#aviso').textContent = mensagemDe(erro);
        }
      }));
  });
}

export async function abrirEpi(id) {
  colaboradorId = id;
  const form = $('#form-epi');
  form.reset();
  form.querySelector('.mensagem').textContent = '';
  try {
    await atualizar();
    $('#dialogo-epi').showModal();
  } catch (erro) {
    $('#aviso').textContent = erro.message;
  }
}

async function atualizar() {
  const [ficha, conhecidos] = await Promise.all([api(`/epis/colaborador/${colaboradorId}`), api('/epis/cas')]);
  cas = conhecidos;
  $('#epi-titulo').textContent = `EPI de ${ficha.colaborador.nome}`;
  $('#cas-conhecidos').replaceChildren(...cas.map((c) => el('option', { value: c.numero, label: c.equipamento })));
  $('#epi-entregas').replaceChildren(
    ...(ficha.entregas.length
      ? ficha.entregas.map(linhaDaEntrega)
      : [el('p', { className: 'suave', textContent: 'Nenhum EPI entregue ainda.' })]),
  );
}

function linhaDaEntrega(e) {
  const datas = [
    `entregue em ${dataBr(e.data_entrega)}`,
    `CA válido até ${dataBr(e.ca_validade)}`,
    e.trocar_ate ? `trocar até ${dataBr(e.trocar_ate)}` : null,
    e.devolvido_em ? `baixado em ${dataBr(e.devolvido_em)}` : null,
  ].filter(Boolean).join(' · ');

  const botoes = el('div', { className: 'aviso-botoes' });
  if (!e.devolvido_em) {
    botoes.append(botao('Dar baixa', 'secundario', () => {
      if (confirm('Dar baixa neste EPI (devolvido ou substituído)?')) {
        executar(() => api(`/epis/entregas/${e.id}/devolver`, { metodo: 'POST' }));
      }
    }));
  }
  botoes.append(botao('Excluir', 'perigo', () => {
    if (confirm('Excluir este registro? Para manter o histórico, use "Dar baixa".')) {
      executar(() => api(`/epis/entregas/${e.id}`, { metodo: 'DELETE' }));
    }
  }));

  return el('div', { className: 'periodo' },
    el('div', { className: 'periodo-topo' }, el('strong', { textContent: `${e.equipamento} · CA ${e.ca_numero}` }), botoes),
    el('span', { className: 'suave', textContent: datas }));
}

async function executar(acao) {
  const mensagem = $('#form-epi .mensagem');
  mensagem.textContent = '';
  try {
    await acao();
    await atualizar();
    aoMudar();
    return true;
  } catch (erro) {
    mensagem.textContent = mensagemDe(erro);
    return false;
  }
}

export function iniciarEpi(callback) {
  aoMudar = callback;
  const form = $('#form-epi');
  const dialogo = $('#dialogo-epi');
  dialogo.querySelector('[data-fechar]').addEventListener('click', () => dialogo.close());

  // CA já conhecido: preenche equipamento e validade
  form.elements.ca_numero.addEventListener('change', () => {
    const ca = cas.find((c) => c.numero === form.elements.ca_numero.value.trim());
    if (!ca) return;
    form.elements.equipamento.value = ca.equipamento;
    form.elements.validade.value = ca.validade;
  });

  form.addEventListener('submit', async (evento) => {
    evento.preventDefault();
    const corpo = { colaborador_id: colaboradorId };
    for (const nome of ['ca_numero', 'equipamento', 'validade', 'data_entrega', 'trocar_ate']) {
      corpo[nome] = form.elements[nome].value;
    }
    const salvar = form.querySelector('[type="submit"]');
    salvar.disabled = true;
    if (await executar(() => api('/epis/entregas', { metodo: 'POST', corpo }))) form.reset();
    salvar.disabled = false;
  });
}
