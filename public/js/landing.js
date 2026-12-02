// Só uma entrada na abertura: o título sobe e o restante aparece. Nada preso à rolagem.
// Sem GSAP ou com "reduzir movimento", o conteúdo aparece normalmente.
if (window.gsap && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
  gsap.from('.linha-titulo > span', { yPercent: 105, duration: 0.7, stagger: 0.1, ease: 'power3.out', clearProps: 'transform' });
  gsap.from('.anima', { y: 12, opacity: 0, duration: 0.5, delay: 0.3, stagger: 0.1, ease: 'power2.out', clearProps: 'opacity,transform' });
}
