// Animações são um extra: sem GSAP ou com "reduzir movimento", o conteúdo aparece normalmente.
if (window.gsap && window.ScrollTrigger && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
  gsap.registerPlugin(ScrollTrigger);

  gsap.from('.anima', { y: 28, opacity: 0, duration: 0.8, stagger: 0.1, ease: 'power3.out', clearProps: 'opacity,transform' });
  gsap.from('.lembrete', { x: 24, opacity: 0, duration: 0.6, stagger: 0.14, delay: 0.5, ease: 'power2.out', clearProps: 'opacity,transform' });

  gsap.utils.toArray('.revela').forEach((elemento) => {
    gsap.from(elemento, {
      y: 36,
      opacity: 0,
      duration: 0.7,
      ease: 'power2.out',
      clearProps: 'opacity,transform',
      scrollTrigger: { trigger: elemento, start: 'top 90%', once: true },
    });
  });
}
