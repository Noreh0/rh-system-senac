import { api } from './api.js';
import { el, dataBr, selo } from './dom.js';

const SITUACOES = {
  vencida: ['desligado', 'Vencida'],
  fora_do_prazo: ['desligado', 'Fora do prazo'],
  urgente: ['afastado', 'Urgente'],
  a_programar: ['ferias', 'A programar'],
  a_completar: ['', 'A completar'],
  em_aquisicao: ['', 'Em aquisição'],
  programado: ['ativo', 'Programadas'],
  quitado: ['ativo', 'Quitado'],
};
const etiqueta = (situacao) => selo(...SITUACOES[situacao]);

const dialogo = document.querySelector('#dialogo-ferias');
const form = document.querySelector('#form-ferias');
const mensagem = form.querySelector('.mensagem');
let colaboradorId;
let aoMudar = () => {};

/** Lista de avisos, usada na seção Férias e na visão geral. */
export function listaDeAvisos(avisos) {
  if (!avisos.length) return [el('p', { className: 'suave', textContent: 'Nenhum aviso de férias no momento.' })];
  return avisos.map((a) =>
    el('div', { className: `aviso-ferias ${a.situacao}` },
      el('div', {},
        el('strong', { textContent: a.titulo }),
        el('span', {
          className: 'suave',
          textContent: `${a.setor} · matrícula ${a.matricula} · saldo de ${a.saldo} dias · `
            + `período ${dataBr(a.aquisitivo_inicio)} a ${dataBr(a.aquisitivo_fim)}`,
        })),
      etiqueta(a.situacao),
      el('button', {
        type: 'button',
        className: 'botao secundario pequeno',
        textContent: 'Abrir',
        onclick: () => abrirFerias(a.colaborador_id),
      })));
}

export async function abrirFerias(id) {
  colaboradorId = id;
  mensagem.textContent = '';
  form.reset();
  try {
    await atualizar();
    dialogo.showModal();
  } catch (erro) {
    document.querySelector('#aviso').textContent = erro.message;
  }
}

async function atualizar() {
  const { colaborador, periodos } = await api(`/ferias/colaborador/${colaboradorId}`);
  document.querySelector('#ferias-titulo').textContent = `Férias de ${colaborador.nome}`;
  document.querySelector('#ferias-periodos').replaceChildren(
    ...(periodos.length
      ? periodos.map(blocoDoPeriodo)
      : [el('p', { className: 'suave', textContent: 'Admissão ainda no futuro.' })]),
  );

  const abertos = periodos.filter((p) => p.saldo > 0);
  form.elements.periodo.replaceChildren(
    ...abertos.map((p) => el('option', {
      value: p.numero,
      textContent: `${p.numero}º período · saldo ${p.saldo} dias`,
    })),
  );
  form.querySelector('fieldset').disabled = !abertos.length;
}

function blocoDoPeriodo(p) {
  const bloco = el('div', { className: 'periodo' },
    el('div', { className: 'periodo-topo' },
      el('strong', { textContent: `${p.numero}º período: ${dataBr(p.aquisitivo_inicio)} a ${dataBr(p.aquisitivo_fim)}` }),
      etiqueta(p.situacao)));

  if (p.saldo > 0) {
    bloco.append(el('span', {
      className: 'suave',
      textContent: `Saldo ${p.saldo} dias · começar até ${dataBr(p.limite_inicio)} · avisar até ${dataBr(p.aviso_ate)}`,
    }));
  }
  for (const r of p.registros) {
    const texto = r.data_inicio
      ? `${r.dias} dias a partir de ${dataBr(r.data_inicio)}${r.abono_dias ? ` + ${r.abono_dias} de abono` : ''}`
      : `${r.dias} dias quitados antes do sistema`;
    bloco.append(el('div', { className: 'periodo-linha' },
      el('span', { textContent: texto }),
      el('button', {
        type: 'button',
        className: 'botao perigo pequeno',
        textContent: 'Excluir',
        onclick: () => {
          if (confirm('Excluir este lançamento de férias?')) executar(() => api(`/ferias/${r.id}`, { metodo: 'DELETE' }));
        },
      })));
  }
  // Só faz sentido para períodos que já foram completados
  if (p.saldo > 0 && !['em_aquisicao', 'a_completar'].includes(p.situacao)) {
    bloco.append(el('button', {
      type: 'button',
      className: 'botao secundario pequeno',
      textContent: 'Já quitado antes do sistema',
      onclick: () => {
        if (!confirm(`Marcar os ${p.saldo} dias do ${p.numero}º período como já quitados?`)) return;
        executar(() => api('/ferias', {
          metodo: 'POST',
          corpo: { colaborador_id: colaboradorId, periodo: p.numero, data_inicio: null },
        }));
      },
    }));
  }
  return bloco;
}

// Grava, redesenha o diálogo e avisa o painel.
async function executar(acao) {
  mensagem.textContent = '';
  try {
    await acao();
    form.reset();
    await atualizar();
    aoMudar();
  } catch (erro) {
    mensagem.textContent = Object.values(erro.campos ?? {}).join(' ') || erro.message;
  }
}

export function iniciarFerias(callback) {
  aoMudar = callback;
  document.querySelector('#fechar-ferias').addEventListener('click', () => dialogo.close());
  form.addEventListener('submit', async (evento) => {
    evento.preventDefault();
    const { periodo, data_inicio: inicio, dias, abono_dias: abono } = form.elements;
    if (!inicio.value) {
      mensagem.textContent = 'Informe a data de início.';
      return;
    }
    const botao = form.querySelector('[type="submit"]');
    botao.disabled = true;
    await executar(() => api('/ferias', {
      metodo: 'POST',
      corpo: {
        colaborador_id: colaboradorId,
        periodo: Number(periodo.value),
        data_inicio: inicio.value,
        dias: Number(dias.value),
        abono_dias: Number(abono.value),
      },
    }));
    botao.disabled = false;
  });
}
