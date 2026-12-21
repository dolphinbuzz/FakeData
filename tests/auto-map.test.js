import { describe, expect, it } from "vitest";
import {
  AUTO_MAP_LIMITS,
  applyAutoMapSnapshot,
  autoMapMatchPattern,
  countAutoMapResults,
  isAutoMapSessionActiveFor,
  isDynamicSegment,
  normalizeRoute,
  profileMatchesPage,
  sanitizeAutoMapElement
} from "../src/scripts/domain/auto-map.js";

function element(selector, extra = {}) {
  return {
    key: `${selector}::0`,
    selector,
    label: selector.replace(/[^a-z]/gi, " ").trim() || "campo",
    inferredType: "text",
    tagName: "input",
    inputType: "text",
    selectorRule: "id",
    selectorStatus: "stable",
    selectorSuggestion: "",
    locatorName: `pagina-${selector.replace(/[^a-z]/gi, "")}-text`,
    ...extra
  };
}

function snapshotOf(...selectors) {
  return selectors.map((selector) => element(selector));
}

const URL_CADASTRO = "https://app.example.test/clientes/42/editar?aba=dados#topo";

describe("isDynamicSegment", () => {
  it("reconhece IDs numéricos, UUID, ObjectId e tokens longos com letras e dígitos", () => {
    expect(isDynamicSegment("42")).toBe(true);
    expect(isDynamicSegment("3f2504e0-4f89-11d3-9a0c-0305e82c3301")).toBe(true);
    expect(isDynamicSegment("507f1f77bcf86cd799439011")).toBe(true);
    expect(isDynamicSegment("01ARZ3NDEKTSV4RRFFQ69G5FAV")).toBe(true);
  });

  it("mantém segmentos de rota com nome legível, mesmo com números no meio", () => {
    expect(isDynamicSegment("clientes")).toBe(false);
    expect(isDynamicSegment("Register.html")).toBe(false);
    expect(isDynamicSegment("v2")).toBe(false);
    expect(isDynamicSegment("etapa-2")).toBe(false);
    expect(isDynamicSegment("")).toBe(false);
  });
});

describe("normalizeRoute", () => {
  it("troca IDs do caminho por :id e ignora query string e âncora comum", () => {
    expect(normalizeRoute(URL_CADASTRO)).toEqual({
      origin: "https://app.example.test",
      path: "/clientes/:id/editar",
      key: "https://app.example.test/clientes/:id/editar"
    });
  });

  it("dá a mesma chave para URLs do mesmo caminho com IDs e parâmetros diferentes", () => {
    const first = normalizeRoute("https://app.example.test/pedidos/3f2504e0-4f89-11d3-9a0c-0305e82c3301?x=1");
    const second = normalizeRoute("https://app.example.test/pedidos/9b2d1c3e-1111-4222-8333-944455556666/");
    expect(first.key).toBe(second.key);
    expect(first.path).toBe("/pedidos/:id");
  });

  it("separa caminhos diferentes e mantém a rota de SPA com hash (#/...)", () => {
    expect(normalizeRoute("https://app.example.test/").path).toBe("/");
    expect(normalizeRoute("https://app.example.test/#/usuarios/7?modo=1").path).toBe("/#/usuarios/:id");
    expect(normalizeRoute("https://app.example.test/Register.html").path).toBe("/Register.html");
    expect(normalizeRoute("https://app.example.test/Register.html").key)
      .not.toBe(normalizeRoute("https://app.example.test/Index.html").key);
  });

  it("devolve null para URL inválida ou fora de http(s)", () => {
    expect(normalizeRoute("não é url")).toBeNull();
    expect(normalizeRoute("chrome://extensions")).toBeNull();
  });
});

describe("sanitizeAutoMapElement", () => {
  it("guarda só seletor e metadados: nunca o valor digitado", () => {
    const sanitized = sanitizeAutoMapElement(element("#senha", {
      inputType: "password",
      value: "minha-senha-secreta",
      checked: true,
      textContent: "qualquer"
    }));
    expect(sanitized).not.toHaveProperty("value");
    expect(sanitized).not.toHaveProperty("checked");
    expect(sanitized).not.toHaveProperty("textContent");
    expect(JSON.stringify(sanitized)).not.toContain("minha-senha-secreta");
    expect(sanitized).toMatchObject({
      key: "auto::#senha",
      selector: "#senha",
      dataType: "text",
      fixed: false,
      fixedValue: ""
    });
  });

  it("usa o tipo inferido como tipo de dado e marca botões como botão", () => {
    expect(sanitizeAutoMapElement(element("#cpf", { inferredType: "cpf" })).dataType).toBe("cpf");
    const button = sanitizeAutoMapElement(element("#enviar", { kind: "button", inferredType: "button", tagName: "button" }));
    expect(button.kind).toBe("button");
    expect(button.dataType).toBe("button");
  });

  it("descarta elemento sem seletor", () => {
    expect(sanitizeAutoMapElement(element(""))).toBeNull();
    expect(sanitizeAutoMapElement(null)).toBeNull();
  });
});

describe("applyAutoMapSnapshot", () => {
  const now = 1_700_000_000_000;

  it("cria o primeiro estado do caminho como um perfil normal, sem tocar nos perfis existentes", () => {
    const legacy = { id: "manual", name: "Cadastro", pageUrl: "https://app.example.test/clientes/42/editar", fields: [] };
    const { pages, outcome } = applyAutoMapSnapshot([legacy], snapshotOf("#nome", "#email"), { url: URL_CADASTRO, now });

    expect(pages[0]).toBe(legacy);
    expect(pages).toHaveLength(2);
    const created = pages[1];
    expect(created).toMatchObject({
      id: "auto::https://app.example.test/clientes/:id/editar::1",
      name: "Automático /clientes/:id/editar · estado 1",
      pageUrl: "https://app.example.test/clientes/42/editar",
      autoMap: {
        route: "https://app.example.test/clientes/:id/editar",
        path: "/clientes/:id/editar",
        state: 1,
        createdAt: now,
        updatedAt: now
      }
    });
    expect(created.fields.map((field) => field.selector)).toEqual(["#nome", "#email"]);
    expect(created.audit).toHaveLength(2);
    expect(outcome).toMatchObject({ status: "created", state: 1, added: 2, stateCount: 1, elementCount: 2 });
  });

  it("não duplica elementos já salvos no mesmo estado e ignora seletores repetidos no snapshot", () => {
    const first = applyAutoMapSnapshot([], snapshotOf("#nome", "#email"), { url: URL_CADASTRO, now });
    const again = applyAutoMapSnapshot(first.pages, snapshotOf("#email", "#nome", "#nome"), { url: URL_CADASTRO, now: now + 1 });

    expect(again.outcome.status).toBe("unchanged");
    expect(again.pages).toBe(first.pages);
    expect(again.pages[0].fields).toHaveLength(2);
  });

  it("acrescenta mudanças pequenas (menos de 3 elementos novos) ao estado mais parecido", () => {
    const first = applyAutoMapSnapshot([], snapshotOf("#nome", "#email"), { url: URL_CADASTRO, now });
    const next = applyAutoMapSnapshot(first.pages, snapshotOf("#nome", "#email", "#erro-email", "#ok"), { url: URL_CADASTRO, now: now + 5 });

    expect(next.outcome).toMatchObject({ status: "updated", state: 1, added: 2, stateCount: 1, elementCount: 4 });
    expect(next.pages).toHaveLength(1);
    expect(next.pages[0].fields.map((field) => field.selector)).toEqual(["#nome", "#email", "#erro-email", "#ok"]);
    expect(next.pages[0].autoMap.updatedAt).toBe(now + 5);
    expect(next.pages[0].autoMap.createdAt).toBe(now);
  });

  it("acrescenta ao mesmo estado quando 80% ou mais do que está na tela já é conhecido", () => {
    const base = Array.from({ length: 20 }, (_, index) => `#campo-${index}`);
    const first = applyAutoMapSnapshot([], snapshotOf(...base), { url: URL_CADASTRO, now });
    const next = applyAutoMapSnapshot(first.pages, snapshotOf(...base, "#a", "#b", "#c", "#d"), { url: URL_CADASTRO, now });

    expect(next.outcome).toMatchObject({ status: "updated", added: 4, stateCount: 1 });
  });

  it("cria um novo estado quando a tela muda bastante no mesmo caminho", () => {
    const first = applyAutoMapSnapshot([], snapshotOf("#nome", "#email", "#continuar"), { url: URL_CADASTRO, now });
    const next = applyAutoMapSnapshot(
      first.pages,
      snapshotOf("#continuar", "#cartao", "#validade", "#cvv"),
      { url: "https://app.example.test/clientes/99/editar?aba=pagamento", now: now + 10 }
    );

    expect(next.outcome).toMatchObject({ status: "created", state: 2, added: 4, stateCount: 2, elementCount: 4 });
    expect(next.pages).toHaveLength(2);
    expect(next.pages[1].fields.map((field) => field.selector)).toEqual(["#continuar", "#cartao", "#validade", "#cvv"]);
    expect(next.pages[1].name).toBe("Automático /clientes/:id/editar · estado 2");
    // Voltar para a primeira tela não cria um terceiro estado.
    const back = applyAutoMapSnapshot(next.pages, snapshotOf("#nome", "#email"), { url: URL_CADASTRO, now: now + 20 });
    expect(back.outcome.status).toBe("unchanged");
  });

  it("mantém cada caminho com os seus próprios estados", () => {
    const first = applyAutoMapSnapshot([], snapshotOf("#nome"), { url: URL_CADASTRO, now });
    const other = applyAutoMapSnapshot(first.pages, snapshotOf("#nome"), { url: "https://app.example.test/login", now });

    expect(other.outcome).toMatchObject({ status: "created", state: 1 });
    expect(other.pages.map((page) => page.autoMap.route)).toEqual([
      "https://app.example.test/clientes/:id/editar",
      "https://app.example.test/login"
    ]);
  });

  it("limita os elementos por estado e avisa", () => {
    const many = Array.from({ length: 7 }, (_, index) => `#c${index}`);
    const limits = { ...AUTO_MAP_LIMITS, maxElementsPerState: 5 };
    const { pages, outcome } = applyAutoMapSnapshot([], snapshotOf(...many), { url: URL_CADASTRO, now, limits });

    expect(pages[0].fields).toHaveLength(5);
    expect(outcome).toMatchObject({ status: "created", added: 5, truncated: 2 });
    expect(outcome.warning).toMatch(/limite de 5 elementos/i);
  });

  it("não cria estado além do limite por caminho e avisa", () => {
    const limits = { ...AUTO_MAP_LIMITS, maxStatesPerRoute: 1 };
    const first = applyAutoMapSnapshot([], snapshotOf("#a", "#b", "#c"), { url: URL_CADASTRO, now, limits });
    const next = applyAutoMapSnapshot(first.pages, snapshotOf("#x", "#y", "#z"), { url: URL_CADASTRO, now, limits });

    expect(next.pages).toBe(first.pages);
    expect(next.outcome.status).toBe("limit-states");
    expect(next.outcome.warning).toMatch(/limite de 1 estado/i);
  });

  it("não cria caminho além do limite por site e avisa", () => {
    const limits = { ...AUTO_MAP_LIMITS, maxRoutesPerSite: 1 };
    const first = applyAutoMapSnapshot([], snapshotOf("#a"), { url: URL_CADASTRO, now, limits });
    const next = applyAutoMapSnapshot(first.pages, snapshotOf("#a"), { url: "https://app.example.test/outra", now, limits });

    expect(next.pages).toBe(first.pages);
    expect(next.outcome.status).toBe("limit-routes");
    expect(next.outcome.warning).toMatch(/limite de 1 caminho/i);
  });

  it("não salva snapshot vazio nem URL inválida", () => {
    expect(applyAutoMapSnapshot([], [], { url: URL_CADASTRO, now }).outcome.status).toBe("empty");
    expect(applyAutoMapSnapshot([], snapshotOf("#a"), { url: "about:blank", now }).outcome.status).toBe("invalid-url");
  });

  it("numera o novo estado depois do maior existente, mesmo que um estado tenha sido excluído", () => {
    const first = applyAutoMapSnapshot([], snapshotOf("#a", "#b", "#c"), { url: URL_CADASTRO, now });
    const second = applyAutoMapSnapshot(first.pages, snapshotOf("#x", "#y", "#z"), { url: URL_CADASTRO, now });
    const withoutFirst = second.pages.filter((page) => page.autoMap.state !== 1);
    const third = applyAutoMapSnapshot(withoutFirst, snapshotOf("#k", "#l", "#m"), { url: URL_CADASTRO, now });

    expect(third.outcome.state).toBe(3);
    expect(new Set(third.pages.map((page) => page.id)).size).toBe(third.pages.length);
  });
});

describe("profileMatchesPage", () => {
  it("perfis antigos (sem autoMap) continuam casando só pela URL normalizada", () => {
    const legacy = { id: "1", name: "x", pageUrl: "https://app.example.test/clientes/42/editar", fields: [] };
    expect(profileMatchesPage(legacy, URL_CADASTRO)).toBe(true);
    expect(profileMatchesPage(legacy, "https://app.example.test/clientes/43/editar")).toBe(false);
  });

  it("perfis automáticos casam com qualquer URL do mesmo caminho normalizado", () => {
    const { pages } = applyAutoMapSnapshot([], snapshotOf("#nome"), { url: URL_CADASTRO, now: 1 });
    expect(profileMatchesPage(pages[0], "https://app.example.test/clientes/43/editar?aba=2")).toBe(true);
    expect(profileMatchesPage(pages[0], "https://app.example.test/clientes/43")).toBe(false);
    expect(profileMatchesPage(null, URL_CADASTRO)).toBe(false);
  });

  it("em SPA com rota por hash, o perfil automático não casa com outra rota da mesma página", () => {
    const { pages } = applyAutoMapSnapshot([], snapshotOf("#nome"), { url: "https://app.example.test/#/usuarios/7", now: 1 });
    expect(profileMatchesPage(pages[0], "https://app.example.test/#/usuarios/8")).toBe(true);
    expect(profileMatchesPage(pages[0], "https://app.example.test/#/login")).toBe(false);
  });
});

describe("sessão do mapeamento automático", () => {
  it("vale só para a origem em que foi iniciada e enquanto ativa", () => {
    const session = { active: true, paused: false, origin: "https://app.example.test", startedAt: 1 };
    expect(isAutoMapSessionActiveFor(session, "https://app.example.test/x")).toBe(true);
    expect(isAutoMapSessionActiveFor(session, "https://outro.example.test/x")).toBe(false);
    expect(isAutoMapSessionActiveFor({ ...session, active: false }, "https://app.example.test/x")).toBe(false);
    expect(isAutoMapSessionActiveFor(null, "https://app.example.test/x")).toBe(false);
  });

  it("monta o padrão de correspondência do content script registrado, sem porta", () => {
    expect(autoMapMatchPattern("https://app.example.test")).toBe("https://app.example.test/*");
    expect(autoMapMatchPattern("http://localhost:8080")).toBe("http://localhost/*");
    expect(autoMapMatchPattern("chrome://extensions")).toBe("");
  });

  it("conta estados e caminhos gravados desde o início da sessão", () => {
    const pages = [
      { id: "m", fields: [] },
      { id: "a", fields: [], autoMap: { route: "r1", state: 1, updatedAt: 50 } },
      { id: "b", fields: [], autoMap: { route: "r1", state: 2, updatedAt: 150 } },
      { id: "c", fields: [], autoMap: { route: "r2", state: 1, updatedAt: 200 } }
    ];
    expect(countAutoMapResults(pages, 100)).toEqual({ states: 2, routes: 2 });
    expect(countAutoMapResults(undefined, 0)).toEqual({ states: 0, routes: 0 });
  });
});
