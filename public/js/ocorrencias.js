import { api } from './api.js';
import { el, dataBr } from './dom.js';

const $ = (s) => document.querySelector(s);
const TIPOS = { falta: 'Falta', atestado: 'Atestado', afastamento: 'Afastamento', hora_extra: 'Hora extra' };
let colaboradorId;
let aoMudar = () => {};

const mensagemDe = (erro) => Object.values(erro.campos ?? {}).join(' ') || erro.message;

export async function abrirOcorrencias(id) {
  colaboradorId = id;
  const form = $('#form-ocorrencia');
  form.reset();
  form.querySelector('.mensagem').textContent = '';
  rotularQuantidade();
  try {
    await atualizar();
    $('#dialogo-ocorrencia').showModal();
  } catch (erro) {
    $('#aviso').textContent = erro.message;
  }
}

async function atualizar() {
  const { colaborador, ocorrencias } = await api(`/ocorrencias/colaborador/${colaboradorId}`);
  $('#ocorrencia-titulo').textContent = `Ocorrências de ${colaborador.nome}`;
  $('#lista-ocorrencias').replaceChildren(
    ...(ocorrencias.length
      ? ocorrencias.map(linha)
      : [el('p', { className: 'suave', textContent: 'Nenhuma ocorrência registrada.' })]),
  );
}

function linha(o) {
  const quanto = o.tipo === 'hora_extra' ? `${Number(o.horas).toLocaleString('pt-BR')} h` : `${o.dias} dia(s)`;
  return el('div', { className: 'periodo' },
    el('div', { className: 'periodo-linha' },
      el('span', { textContent: [dataBr(o.data), TIPOS[o.tipo], quanto, o.observacao].filter(Boolean).join(' · ') }),
      el('button', {
        type: 'button',
        className: 'botao perigo pequeno',
        textContent: 'Excluir',
        onclick: () => {
          if (confirm('Excluir esta ocorrência?')) executar(() => api(`/ocorrencias/${o.id}`, { metodo: 'DELETE' }));
        },
      })));
}

async function executar(acao) {
  const mensagem = $('#form-ocorrencia .mensagem');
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

function rotularQuantidade() {
  const horas = $('#form-ocorrencia').elements.tipo.value === 'hora_extra';
  $('#rotulo-quantidade').textContent = horas ? 'Quantidade de horas' : 'Quantidade de dias corridos';
}

export function iniciarOcorrencias(callback) {
  aoMudar = callback;
  const form = $('#form-ocorrencia');
  const dialogo = $('#dialogo-ocorrencia');
  dialogo.querySelector('[data-fechar]').addEventListener('click', () => dialogo.close());
  form.elements.tipo.addEventListener('change', rotularQuantidade);

  form.addEventListener('submit', async (evento) => {
    evento.preventDefault();
    const corpo = { colaborador_id: colaboradorId };
    for (const nome of ['tipo', 'data', 'quantidade', 'observacao']) corpo[nome] = form.elements[nome].value;
    const salvar = form.querySelector('[type="submit"]');
    salvar.disabled = true;
    if (await executar(() => api('/ocorrencias', { metodo: 'POST', corpo }))) {
      form.reset();
      rotularQuantidade();
    }
    salvar.disabled = false;
  });
}
