// Resultado de uma medição como a página devolve (performance-page-audit.js), com os
// problemas da proposta: imagem pesada, CSS e script bloqueantes, tarefa longa e salto.
export function performanceSample(overrides = {}) {
  const base = {
    page: { url: "https://loja.test/vitrine" },
    spa: false,
    restored: false,
    hidden: false,
    viewport: { width: 1280, height: 720, ratio: 1 },
    metrics: { lcp: 4390, cls: 0.04, fcp: 1910, ttfb: 420, load: 4620 },
    inp: null,
    lcpElement: { tag: "img", width: 1200, height: 600, selector: '[data-testid="hero-banner"]', url: "https://loja.test/img/banner-verao.png" },
    shift: { tag: "section", selector: "#ofertas", value: 0.04 },
    longTasks: [{ start: 1750, duration: 230 }, { start: 2500, duration: 390 }],
    slowScripts: [{ url: "https://loja.test/js/vendor.js", inline: false, duration: 390 }],
    dom: { count: 1842, largest: { tag: "ul", selector: '[data-testid="product-grid"]', count: 1240 } },
    images: [{ selector: '[data-testid="hero-banner"]', url: "https://loja.test/img/banner-verao.png", bytes: 2_100_000, natural: [4000, 2000], shown: [1200, 600], needed: [1200, 600] }],
    resources: [
      { url: "https://loja.test/vitrine", type: "html", bytes: 38_000, start: 0, end: 610, blocking: false, cached: false },
      { url: "https://loja.test/css/base.css", type: "css", bytes: 90_000, start: 630, end: 1500, blocking: true, cached: false },
      { url: "https://loja.test/css/tema.css", type: "css", bytes: 58_000, start: 640, end: 1720, blocking: true, cached: false },
      { url: "https://loja.test/js/vendor.js", type: "script", bytes: 812_000, start: 660, end: 1800, blocking: true, cached: false },
      { url: "https://loja.test/img/banner-verao.png", type: "image", bytes: 2_100_000, start: 900, end: 4340, blocking: false, cached: false },
      { url: "https://loja.test/api/itens", type: "api", bytes: 96_000, start: 2500, end: 3300, blocking: false, cached: false },
      { url: "https://cdn.x.test/pixel.js", type: "script", bytes: null, start: 700, end: 900, blocking: false, cached: false }
    ],
    afterLoad: 0
  };
  return { ...base, ...overrides, metrics: { ...base.metrics, ...(overrides.metrics || {}) } };
}
