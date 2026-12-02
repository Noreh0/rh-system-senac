import { api } from './api.js';
import { el, dataBr, selo } from './dom.js';

const CATEGORIAS = { salario: 'Salário', boleto: 'Boleto', outro: 'Outro' };
const SITUACOES = {
  atrasado: ['desligado', 'Atrasado'],
  hoje: ['afastado', 'Vence hoje'],
  semana: ['afastado', 'Nesta semana'],
  proximo: ['ferias', 'Próximo'],
  futuro: ['', 'Futuro'],
};
const reais = (v) => Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const $ = (s) => document.querySelector(s);

let editando = null;
let aoMudar = () => {};

const botao = (texto, classe, onclick) =>
  el('button', { type: 'button', className: `botao ${classe} pequeno`, textContent: texto, onclick });

async function executar(acao) {
  $('#aviso').textContent = '';
  try {
    await acao();
    aoMudar();
  } catch (erro) {
    $('#aviso').textContent = erro.message;
  }
}

export function listaDePagamentos(itens) {
  if (!itens.length) return [el('p', { className: 'suave', textContent: 'Nenhum pagamento pendente por aqui.' })];
  return itens.map((p) => {
    const detalhes = [
      CATEGORIAS[p.categoria],
      p.recorrente ? 'todo mês' : 'uma vez',
      p.valor ? reais(p.valor) : null,
      p.linha_digitavel ? `linha ${p.linha_digitavel}` : null,
      p.observacao,
    ].filter(Boolean).join(' · ');

    return el('div', { className: `aviso-ferias ${p.situacao}` },
      el('div', {}, el('strong', { textContent: p.aviso }), el('span', { className: 'suave', textContent: detalhes })),
      selo(...SITUACOES[p.situacao]),
      el('div', { className: 'aviso-botoes' },
        botao('Marcar pago', 'secundario', () => {
          if (!confirm(`Marcar "${p.titulo}" de ${dataBr(p.vencimento)} como pago?`)) return;
          executar(() => api(`/compromissos/${p.id}/concluir`, { metodo: 'POST', corpo: { vencimento: p.vencimento } }));
        }),
        botao('Editar', 'secundario', () => abrirPagamento(p)),
        botao('Excluir', 'perigo', () => {
          if (confirm(`Excluir "${p.titulo}"?`)) executar(() => api(`/compromissos/${p.id}`, { metodo: 'DELETE' }));
        })));
  });
}

export function abrirPagamento(item = null) {
  editando = item;
  const form = $('#form-pagamento');
  form.reset();
  form.querySelector('.mensagem').textContent = '';
  $('#pagamento-titulo').textContent = item ? 'Editar pagamento' : 'Novo pagamento';
  if (item) {
    for (const nome of ['titulo', 'categoria', 'vencimento', 'valor', 'linha_digitavel']) {
      form.elements[nome].value = item[nome] ?? '';
    }
    form.elements.recorrente.value = String(Boolean(item.recorrente));
  }
  $('#dialogo-pagamento').showModal();
}

async function lerBoleto(evento) {
  const arquivo = evento.target.files[0];
  if (!arquivo) return;
  const form = $('#form-pagamento');
  const mensagem = form.querySelector('.mensagem');
  mensagem.textContent = 'Lendo o boleto…';
  try {
    const resposta = await fetch('/api/compromissos/ler-boleto', {
      method: 'POST',
      headers: { 'Content-Type': 'application/pdf' },
      body: arquivo,
    });
    const dados = await resposta.json().catch(() => ({}));
    if (!resposta.ok) throw new Error(dados.erro || 'Não foi possível ler o PDF.');

    form.elements.categoria.value = 'boleto';
    form.elements.vencimento.value = dados.vencimento ?? '';
    form.elements.valor.value = dados.valor?.replace('.', ',') ?? '';
    form.elements.linha_digitavel.value = dados.linha_digitavel;
    if (!form.elements.titulo.value) {
      form.elements.titulo.value = `Boleto ${arquivo.name.replace(/\.pdf$/i, '')}`.slice(0, 140);
    }
    mensagem.textContent = dados.vencimento
      ? 'Preenchido a partir do PDF. Confira antes de salvar.'
      : 'Este boleto não traz vencimento. Preencha a data.';
  } catch (erro) {
    mensagem.textContent = erro.message;
  }
}

export function iniciarPagamentos(callback) {
  aoMudar = callback;
  const form = $('#form-pagamento');
  const dialogo = $('#dialogo-pagamento');
  dialogo.querySelector('[data-fechar]').addEventListener('click', () => dialogo.close());
  $('#boleto-pdf').addEventListener('change', lerBoleto);

  form.addEventListener('submit', async (evento) => {
    evento.preventDefault();
    const corpo = {};
    for (const nome of ['titulo', 'categoria', 'vencimento', 'valor', 'linha_digitavel']) {
      corpo[nome] = form.elements[nome].value;
    }
    corpo.recorrente = form.elements.recorrente.value === 'true';

    const salvar = form.querySelector('[type="submit"]');
    salvar.disabled = true;
    try {
      await api(`/compromissos${editando ? `/${editando.id}` : ''}`, { metodo: editando ? 'PUT' : 'POST', corpo });
      dialogo.close();
      aoMudar();
    } catch (erro) {
      form.querySelector('.mensagem').textContent = Object.values(erro.campos ?? {}).join(' ') || erro.message;
    } finally {
      salvar.disabled = false;
    }
  });
}
