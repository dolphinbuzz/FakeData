// Ponto único de limpeza do relatório de acessibilidade: variantes dos valores dos campos,
// o "casador" que troca cada ocorrência por *** e a varredura recursiva do relatório inteiro.
import { describe, expect, it } from "vitest";
import {
  MASK,
  STRUCTURAL_KEYS,
  createSecretMatcher,
  sanitizeReport,
  secretVariants
} from "../src/scripts/domain/a11y-field-values.js";

const variantsOf = (entry) => secretVariants([entry]);

describe("secretVariants: as formas em que o valor aparece", () => {
  it("número digitado: como digitado, arredondado em float32, notação científica e formatos locais", () => {
    const variants = variantsOf({ type: "number", value: "12345678909" });
    expect(variants).toEqual(expect.arrayContaining([
      "12345678909", "12345678848", "1.2345678909e+10", "1.23457e+10", "12.345.678.909", "12,345,678,909"
    ]));
  });

  it("decimal: ponto, vírgula e float32", () => {
    const variants = variantsOf({ type: "number", value: "1234.56" });
    expect(variants).toEqual(expect.arrayContaining(["1234.56", "1.234,56", "1234,56", String(Math.fround(1234.56))]));
  });

  it("faixa alta em notação científica", () => {
    const variants = variantsOf({ type: "range", value: "1e21" });
    expect(variants).toEqual(expect.arrayContaining(["1e21", "1e+21"]));
  });

  it("CPF e telefone com e sem pontuação", () => {
    expect(variantsOf({ type: "text", value: "123.456.789-09" })).toEqual(expect.arrayContaining(["123.456.789-09", "12345678909"]));
    expect(variantsOf({ type: "text", value: "12345678909" })).toEqual(expect.arrayContaining(["123.456.789-09", "(12) 34567-8909"]));
    expect(variantsOf({ type: "tel", value: "(11) 98765-4321" })).toEqual(expect.arrayContaining(["11987654321", "11 98765-4321", "98765-4321"]));
    expect(variantsOf({ type: "text", value: "01310100" })).toEqual(expect.arrayContaining(["01310-100"]));
    expect(variantsOf({ type: "text", value: "11222333000181" })).toEqual(expect.arrayContaining(["11.222.333/0001-81"]));
  });

  it("data, mês, hora e data e hora nos formatos que o navegador mostra", () => {
    expect(variantsOf({ type: "date", value: "2024-05-10" })).toEqual(expect.arrayContaining(["2024-05-10", "10/05/2024", "05/10/2024", "10 de maio de 2024"]));
    expect(variantsOf({ type: "month", value: "2024-05" })).toEqual(expect.arrayContaining(["05/2024", "maio de 2024"]));
    expect(variantsOf({ type: "time", value: "14:30" })).toEqual(expect.arrayContaining(["14:30", "2:30 PM"]));
    expect(variantsOf({ type: "datetime-local", value: "2024-05-10T14:30" })).toEqual(expect.arrayContaining(["10/05/2024 14:30", "10/05/2024, 14:30"]));
  });

  it("texto em várias linhas: inteiro, com espaços juntados e cada linha", () => {
    const variants = variantsOf({ type: "textarea", value: "Rua das Flores\n  apto 12" });
    expect(variants).toEqual(expect.arrayContaining(["Rua das Flores apto 12", "Rua das Flores", "apto 12"]));
  });

  it("caracteres de HTML também na forma escapada", () => {
    expect(variantsOf({ type: "text", value: "Tom & \"Jerry\"" })).toEqual(expect.arrayContaining(["Tom &amp; &quot;Jerry&quot;"]));
  });

  it("valor vazio não vira segredo", () => {
    expect(secretVariants([{ type: "text", value: "   " }, { type: "text", value: "" }, null])).toEqual([]);
  });
});

describe("createSecretMatcher", () => {
  it("troca toda ocorrência, sem diferenciar maiúsculas, pela mais longa primeiro", () => {
    const matcher = createSecretMatcher(["Maria Silva", "maria"]);
    expect(matcher.mask("Olá, MARIA SILVA e maria")).toBe("Olá, *** e ***");
  });

  it("valor de até 3 caracteres só como palavra inteira (“fim” não vira “***m”)", () => {
    const matcher = createSecretMatcher(["fi", "SP", "1"]);
    expect(matcher.mask("fim de SP, item 1.1")).toBe("fim de ***, item ***.***");
    expect(matcher.mask("SPA 10 a1")).toBe("SPA 10 a1");
  });

  it("valor de 4 ou mais caracteres sai mesmo no meio de outra palavra", () => {
    expect(createSecretMatcher(["1234"]).mask("tel 551234999")).toBe("tel 55***999");
  });

  it("bolinhas de senha viram *** sem revelar o tamanho", () => {
    expect(createSecretMatcher([]).mask("Senha •••••• ok ●●")).toBe("Senha *** ok ***");
  });

  it("contains diz se o texto tem algum valor", () => {
    const matcher = createSecretMatcher(["joao@x.com", "SP"]);
    expect(matcher.contains("mail: JOAO@X.COM")).toBe(true);
    expect(matcher.contains("SPA")).toBe(false);
    expect(matcher.contains("SP")).toBe(true);
  });
});

// Relatório com o mesmo segredo em todo texto que vem da página.
const SECRET = "Segredo-Digitado";
function leakyReport() {
  return {
    version: 1,
    id: "a11y-1",
    page: { title: `Olá ${SECRET}`, url: `https://loja.test/${SECRET}` },
    analyzedAt: "2026-12-22T10:00:00.000Z",
    durationMs: 10,
    withReader: true,
    axeVersion: "4.14.1",
    rules: [{ id: "label", tags: ["wcag2a"], outcome: "violation" }],
    issues: [{
      key: "axe-core:label:violation", ruleId: "label", source: "axe-core", outcome: "violation", severity: "critical",
      kind: "wcag", tags: ["wcag2a"], criteria: ["1.3.1"], conformance: "A",
      title: "Campo sem rótulo", summary: "Resumo fixo", why: "Por quê", fix: "Como", example: "Exemplo",
      nodes: [{ selector: "#nome", html: `<img alt="${SECRET}">`, summary: "Checagem fixa", label: `Rótulo ${SECRET}` }]
    }],
    reader: {
      reading: [{ kind: "element", depth: 0, name: `Nome ${SECRET}`, role: "textbox", roleLabel: "caixa de edição", states: ["obrigatório"], path: "1.0", selector: "#nome", hidden: false, problem: { title: "Sem nome", severity: "serious" } }],
      tab: [{ kind: "element", depth: 0, name: `Botão ${SECRET}`, role: "button", roleLabel: "botão", states: [], path: "1.1", selector: "#ok", hidden: false, problem: null }]
    },
    // Campo novo, que ainda não existe: tem que sair limpo sem ninguém lembrar dele.
    futureField: { nested: [`novo ${SECRET}`, { deeper: SECRET }] }
  };
}

function stringsWithPath(value, path = []) {
  if (typeof value === "string") return [{ path: path.join("."), value }];
  if (Array.isArray(value)) return value.flatMap((item, index) => stringsWithPath(item, [...path, String(index)]));
  if (value && typeof value === "object") return Object.entries(value).flatMap(([key, item]) => stringsWithPath(item, [...path, key]));
  return [];
}

describe("sanitizeReport: varredura recursiva do relatório inteiro", () => {
  it("nenhum texto do relatório, em qualquer nível, guarda o segredo", () => {
    const clean = sanitizeReport(leakyReport(), createSecretMatcher([SECRET]));
    const leaks = stringsWithPath(clean).filter(({ value }) => value.toLowerCase().includes(SECRET.toLowerCase()));
    expect(leaks).toEqual([]);
    expect(clean.page.title).toBe(`Olá ${MASK}`);
    expect(clean.futureField.nested).toEqual([`novo ${MASK}`, { deeper: MASK }]);
    expect(clean.issues[0].nodes[0].html).toBe(`<img alt="${MASK}">`);
  });

  it("campos estruturais e textos fixos do catálogo não mudam (seletor nunca é mascarado)", () => {
    const report = leakyReport();
    const clean = sanitizeReport(report, createSecretMatcher(["nome", "label", "botão", "Campo", "wcag2a", "1.3.1", "Sem"]));
    expect(clean.issues[0]).toMatchObject({ ruleId: "label", tags: ["wcag2a"], criteria: ["1.3.1"], title: "Campo sem rótulo" });
    expect(clean.reader.reading[0]).toMatchObject({ roleLabel: "caixa de edição", problem: { title: "Sem nome" } });
    // "#nome" cita um valor ("nome"): sai nulo, nunca com ***; o "#ok" segue intacto.
    expect(clean.reader.reading[0].selector).toBe(null);
    expect(clean.reader.tab[0].selector).toBe("#ok");
    expect(clean.reader.tab[0].name).toBe(`${MASK} ${SECRET}`);
    expect(clean.rules).toEqual(report.rules);
  });

  it("a lista de chaves estruturais é fechada: mudar a lista exige mudar este teste", () => {
    expect([...STRUCTURAL_KEYS].sort()).toEqual([
      "analyzedAt", "axeVersion", "conformance", "criteria", "depth", "durationMs", "hidden", "id", "key", "kind",
      "outcome", "path", "role", "roleLabel", "rules", "ruleId", "selector", "severity", "source", "states", "tags",
      "version", "withReader"
    ].sort());
  });

  it("não altera o relatório original nem números e booleanos", () => {
    const report = leakyReport();
    const clean = sanitizeReport(report, createSecretMatcher([SECRET, "10"]));
    expect(report.page.title).toContain(SECRET);
    expect(clean.durationMs).toBe(10);
    expect(clean.withReader).toBe(true);
  });
});

// ---------- 4ª auditoria: transformações da própria extensão e desempenho ----------
import { buildFieldSecrets, FIELD_SECRET_LIMITS } from "../src/scripts/domain/a11y-field-values.js";

describe("formas reais de escape do outerHTML (B5)", () => {
  it("atributo escapa só &, \" e NBSP (e < > nas versões novas); texto escapa &, < > e NBSP; o apóstrofo fica", () => {
    const variants = variantsOf({ type: "text", value: "D'Avila & Cia <\"x\">" });
    expect(variants).toEqual(expect.arrayContaining([
      "D'Avila &amp; Cia <&quot;x&quot;>",
      "D'Avila &amp; Cia &lt;&quot;x&quot;&gt;",
      "D'Avila &amp; Cia &lt;\"x\"&gt;"
    ]));
    const matcher = createSecretMatcher(secretVariants([{ type: "text", value: "D'Avila & Cia" }]));
    expect(matcher.mask('<img alt="D\'Avila &amp; Cia"><p>D\'Avila &amp; Cia</p>')).toBe('<img alt="***"><p>***</p>');
  });

  it("NBSP no valor vira &nbsp; no HTML", () => {
    const matcher = createSecretMatcher(secretVariants([{ type: "text", value: "Ana\u00A0Paula" }]));
    expect(matcher.mask('<i title="Ana&nbsp;Paula">Ana&nbsp;Paula</i>')).toBe('<i title="***">***</i>');
  });
});

describe("espaços, maiúsculas e Unicode no texto (B5)", () => {
  it("qualquer sequência de espaços no texto casa com o valor (e o valor com espaços repetidos)", () => {
    expect(createSecretMatcher(["Ana Maria"]).mask("x Ana   Maria\n y")).toBe("x ***\n y");
    expect(createSecretMatcher(["Ana  Maria"]).mask("Ana Maria")).toBe("***");
    expect(createSecretMatcher(["Ana Maria"]).mask("Ana\n\tMaria!")).toBe("***!");
  });

  it("NFC e NFD: valor digitado numa forma, texto na outra", () => {
    const nfc = "Jo\u00E3o Knr";
    const nfd = nfc.normalize("NFD");
    expect(createSecretMatcher(secretVariants([{ type: "text", value: nfc }])).mask(`Olá ${nfd}`)).toBe("Olá ***");
    expect(createSecretMatcher(secretVariants([{ type: "text", value: nfd }])).mask(`Olá ${nfc}`)).toBe("Olá ***");
  });

  it("minúscula que muda de tamanho (İ) não desalinha a troca", () => {
    expect(createSecretMatcher(["İstanbul"]).mask("Cidade: İSTANBUL, fim")).toBe("Cidade: ***, fim");
  });
});

describe("valor codificado em URL", () => {
  it("encodeURIComponent, encodeURI e + no lugar do espaço", () => {
    const variants = variantsOf({ type: "text", value: "Maria UrlKnr/ã" });
    expect(variants).toEqual(expect.arrayContaining(["Maria%20UrlKnr%2F%C3%A3", "Maria%20UrlKnr/%C3%A3", "Maria+UrlKnr%2F%C3%A3"]));
    const matcher = createSecretMatcher(secretVariants([{ type: "text", value: "Maria UrlKnr" }]));
    expect(matcher.mask("https://loja.test/busca/Maria%20UrlKnr")).toBe("https://loja.test/busca/***");
  });
});

describe("desempenho e teto", () => {
  it("8.000 valores com prefixo comum de 200 caracteres: montar e limpar um texto grande em menos de 2 s", () => {
    const prefix = "p".repeat(200);
    const started = performance.now();
    const matcher = createSecretMatcher(Array.from({ length: 8000 }, (_v, i) => `${prefix}${i}`));
    const text = `${prefix}7999 e ${"palavra ".repeat(6000)} ${prefix}x`;
    const masked = matcher.mask(text);
    expect(performance.now() - started).toBeLessThan(2000);
    expect(masked.startsWith("*** e ")).toBe(true);
    expect(masked.endsWith(`${prefix}x`)).toBe(true);
  });

  it("20.000 números: variantes em menos de 3 s", () => {
    const started = performance.now();
    const { secrets, complete } = buildFieldSecrets(Array.from({ length: 20000 }, (_v, i) => ({ type: "number", value: String(1000000 + i * 37) })));
    expect(performance.now() - started).toBeLessThan(3000);
    expect(complete).toBe(true);
    expect(secrets).toContain("1.000.037");
  });

  it("passou do teto de campos ou de tamanho: diz que a limpeza ficou incompleta", () => {
    const many = Array.from({ length: FIELD_SECRET_LIMITS.maxEntries + 1 }, (_v, i) => ({ type: "text", value: `v${i}` }));
    expect(buildFieldSecrets(many).complete).toBe(false);
    const huge = [{ type: "textarea", value: "x".repeat(FIELD_SECRET_LIMITS.maxValueLength + 1) }];
    expect(buildFieldSecrets(huge).complete).toBe(false);
    expect(buildFieldSecrets([{ type: "text", value: "ok" }])).toEqual({ secrets: ["ok"], complete: true });
  });
});
