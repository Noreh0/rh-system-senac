import { api } from './api.js';
import { el } from './dom.js';

const $ = (s) => document.querySelector(s);
let contexto = null; // pessoa da última resposta, para "e as férias dele?"

function balao(quem, ...conteudo) {
  const no = el('div', { className: `balao ${quem}` }, ...conteudo);
  $('#conversa').append(no);
  no.scrollIntoView?.({ block: 'nearest' });
  return no;
}

async function perguntar(pergunta, { id = contexto, escolhido = false } = {}) {
  const botao = $('#form-assistente button');
  botao.disabled = true;
  const espera = balao('sistema', el('p', { textContent: 'Consultando…' }));
  try {
    const r = await api('/assistente', {
      metodo: 'POST',
      corpo: { pergunta, colaborador_id: id, escolhido },
    });
    if (r.colaborador_id) contexto = r.colaborador_id;
    espera.replaceChildren(el('p', { textContent: r.texto }));
    if (r.itens.length) espera.append(el('ul', {}, ...r.itens.map((i) => el('li', { textContent: i }))));
    if (r.opcoes.length) {
      espera.append(el('div', { className: 'sugestoes' }, ...r.opcoes.map((o) =>
        el('button', {
          type: 'button',
          className: 'botao secundario pequeno',
          textContent: o.rotulo,
          onclick: () => {
            balao('eu', el('p', { textContent: o.rotulo }));
            perguntar(pergunta, { id: o.id, escolhido: true });
          },
        }))));
    }
    if (r.fonte === 'ia') espera.append(el('small', { className: 'suave', textContent: 'Pergunta interpretada com ajuda da IA.' }));
  } catch (erro) {
    espera.replaceChildren(el('p', { className: 'erro-campo', textContent: erro.message }));
  } finally {
    botao.disabled = false;
    espera.scrollIntoView?.({ block: 'nearest' });
  }
}

export async function carregarAssistente() {
  const { iaAtiva } = await api('/assistente/estado');
  $('#assistente-estado').textContent = iaAtiva
    ? 'Os dados não saem do sistema. Só quando as regras não entendem a pergunta, ela vai ao Groq com os nomes cadastrados mascarados.'
    : 'IA desligada: as perguntas são entendidas por regras locais.';
}

export function iniciarAssistente() {
  const form = $('#form-assistente');
  const enviar = (texto) => {
    balao('eu', el('p', { textContent: texto }));
    perguntar(texto);
  };
  form.addEventListener('submit', (evento) => {
    evento.preventDefault();
    const texto = form.elements.pergunta.value.trim();
    if (!texto || form.querySelector('button').disabled) return;
    form.reset();
    enviar(texto);
  });
  document.querySelectorAll('#exemplos button').forEach((b) =>
    b.addEventListener('click', () => enviar(b.textContent)));
}
