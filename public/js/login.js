import { api } from './api.js';

const form = document.querySelector('#form-login');
const mensagem = form.querySelector('.mensagem');

if (window.gsap && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
  gsap.from(form, { y: 24, opacity: 0, duration: 0.6, ease: 'power3.out', clearProps: 'opacity,transform' });
}

form.addEventListener('submit', async (evento) => {
  evento.preventDefault();
  const botao = form.querySelector('button');
  botao.disabled = true;
  mensagem.textContent = '';
  try {
    await api('/auth/login', { metodo: 'POST', corpo: Object.fromEntries(new FormData(form)) });
    location.assign('/painel');
  } catch (erro) {
    mensagem.textContent = erro.message;
    botao.disabled = false;
  }
});
