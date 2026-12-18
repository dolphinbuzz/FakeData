// Setup global do Vitest.
//
// Mantém o jsdom real: nada de mocks em protótipos do DOM. Cada teste monta o
// próprio mock do Chrome (tests/fixtures/chrome-mock.js) e a própria página.
import { afterEach, vi } from "vitest";

// jsdom não implementa CSS.escape; o código de produção o usa para montar seletores.
if (!globalThis.CSS?.escape) {
  globalThis.CSS = {
    ...globalThis.CSS,
    escape: (value) => String(value).replace(/([^\w-])/g, "\\$1")
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});
