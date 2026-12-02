// Cria elementos usando só texto: dados do banco nunca viram HTML.
export function el(tag, props = {}, ...filhos) {
  const no = Object.assign(document.createElement(tag), props);
  no.append(...filhos);
  return no;
}

export const dataBr = (iso) => (iso ? iso.split('-').reverse().join('/') : '—');
export const selo = (classe, texto) => el('span', { className: `estado ${classe}`, textContent: texto });
