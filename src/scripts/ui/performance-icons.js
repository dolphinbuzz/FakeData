// Ícones da aba Performance. Cada nota tem forma própria (círculo cheio, triângulo, octógono,
// círculo tracejado) e vem sempre junto da palavra: a cor nunca é a única pista.
const RATING_SHAPES = Object.freeze({
  good: '<circle cx="8" cy="8" r="7" class="perf-shape-fill"></circle><path d="M4.8 8.3l2.2 2.2 4.2-4.6" class="perf-shape-mark"></path>',
  needs: '<path d="M8 1.5L15 14H1z" class="perf-shape-line"></path><path d="M8 6v3.6M8 11.7v.2" class="perf-shape-line"></path>',
  poor: '<path d="M5 1.2h6L14.8 5v6L11 14.8H5L1.2 11V5z" class="perf-shape-fill"></path><path d="M5.5 5.5l5 5M10.5 5.5l-5 5" class="perf-shape-mark"></path>',
  none: '<circle cx="8" cy="8" r="6.3" class="perf-shape-line perf-shape-dashed"></circle>'
});

const icon = (paths) => `<svg viewBox="0 0 24 24" aria-hidden="true">${paths}</svg>`;

export const ICONS = Object.freeze({
  chevron: icon('<path d="M9 6l6 6-6 6"></path>'),
  locate: icon('<circle cx="12" cy="12" r="6"></circle><path d="M12 2v4M12 18v4M2 12h4M18 12h4"></path>'),
  copy: icon('<rect x="8" y="8" width="12" height="12" rx="2"></rect><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"></path>'),
  done: icon('<path d="M5 12.5l4.5 4.5L19 7.5"></path>'),
  now: icon('<path d="M12 4a8 8 0 1 1-8 8"></path>'),
  next: icon('<circle cx="12" cy="12" r="7"></circle>')
});

export function ratingIcon(rating) {
  return `<svg class="perf-rating-icon is-${rating}" viewBox="0 0 16 16" aria-hidden="true">${RATING_SHAPES[rating]}</svg>`;
}
