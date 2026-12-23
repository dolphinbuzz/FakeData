import { describe, expect, it } from "vitest";
import {
  THEME_FILE_FORMAT,
  THEME_FILE_MAX_BYTES,
  THEME_FILE_VERSION,
  THEME_NAME_MAX_LENGTH,
  exportableTheme,
  parseThemeFile,
  serializeTheme,
  themeFileName
} from "../src/scripts/domain/theme-file.js";
import { analyzeCustom, customFromTheme, deriveCustomTokens, normalizeCustom } from "../src/scripts/domain/custom-theme.js";
import { getTheme } from "../src/scripts/domain/themes.js";

const praia = Object.freeze({
  name: "Praia de Iracema",
  base: "light",
  background: "#fff8e7",
  text: "#2b2118",
  accent: "#0b5d8c",
  mark: "#ffd23f"
});

// Monta um arquivo de tema como outra pessoa mandaria, mudando só o que o teste pede.
const fileWith = (overrides = {}) => JSON.stringify({
  format: THEME_FILE_FORMAT,
  version: THEME_FILE_VERSION,
  name: praia.name,
  base: praia.base,
  colors: { background: praia.background, text: praia.text, accent: praia.accent, mark: praia.mark },
  ...overrides
});

describe("theme-file - exportar", () => {
  it("gera um JSON pequeno com formato, versão, nome, base e as quatro cores", () => {
    const content = serializeTheme(praia);
    expect(JSON.parse(content)).toEqual({
      format: "qatools-theme",
      version: 1,
      name: "Praia de Iracema",
      base: "light",
      colors: { background: "#fff8e7", text: "#2b2118", accent: "#0b5d8c", mark: "#ffd23f" }
    });
    expect(content.length).toBeLessThan(THEME_FILE_MAX_BYTES);
  });

  it("não exporta campos que não fazem parte do tema", () => {
    const content = serializeTheme({ ...praia, textSize: "large", motion: "reduce" });
    expect(Object.keys(JSON.parse(content)).sort()).toEqual(["base", "colors", "format", "name", "version"]);
  });

  it("recusa exportar um tema com cor inválida", () => {
    expect(() => serializeTheme({ ...praia, mark: "amarelo" })).toThrow(/Marca-texto/);
  });

  it("nomeia o arquivo pelo nome do tema, sem acentos nem caracteres de caminho", () => {
    expect(themeFileName("Praia de Iracema")).toBe("qatools-tema-praia-de-iracema.json");
    expect(themeFileName("../../Ação: ✨")).toBe("qatools-tema-acao.json");
    expect(themeFileName("")).toBe("qatools-tema.json");
  });
});

describe("theme-file - ida e volta", () => {
  it("exportar e importar o mesmo arquivo reproduz exatamente o tema", () => {
    const imported = parseThemeFile(serializeTheme(praia));
    expect(imported).toEqual(praia);
    expect(deriveCustomTokens(imported)).toEqual(deriveCustomTokens(praia));
  });

  it("o tema importado passa pela mesma normalização do personalizado salvo", () => {
    const imported = parseThemeFile(serializeTheme(praia));
    expect(normalizeCustom(imported)).toEqual(imported);
  });

  it("aceita cores em maiúsculas ou abreviadas e as normaliza", () => {
    const imported = parseThemeFile(fileWith({ colors: { background: "#FFF8E7", text: "#222", accent: "0B5D8C", mark: "#ffd23f" } }));
    expect(imported).toMatchObject({ background: "#fff8e7", text: "#222222", accent: "#0b5d8c" });
  });
});

describe("theme-file - importar arquivo inválido", () => {
  it("recusa JSON malformado", () => {
    expect(() => parseThemeFile("{ quebrado")).toThrow("O arquivo não é um JSON válido.");
  });

  it("recusa arquivo vazio", () => {
    expect(() => parseThemeFile("")).toThrow("O arquivo está vazio.");
  });

  it("recusa arquivo maior que o limite antes de interpretar", () => {
    const huge = fileWith({ name: "x".repeat(THEME_FILE_MAX_BYTES) });
    expect(() => parseThemeFile(huge)).toThrow("O arquivo passa de 4 KB: um tema tem bem menos que isso.");
  });

  it("mede o limite em bytes, não em caracteres", () => {
    const content = fileWith({ name: "é".repeat(2100) });
    expect(content.length).toBeLessThan(THEME_FILE_MAX_BYTES + 200);
    expect(() => parseThemeFile(content)).toThrow(/4 KB/);
  });

  it("importa um tema exportado antes da troca de nome (formato fakedata-theme)", () => {
    expect(parseThemeFile(fileWith({ format: "fakedata-theme" }))).toMatchObject(praia);
  });

  it("recusa JSON que não é um tema do QATools (mapeamentos, por exemplo)", () => {
    expect(() => parseThemeFile(JSON.stringify({ version: 1, profiles: [] }))).toThrow("Este arquivo não é um tema do QATools.");
    expect(() => parseThemeFile("[]")).toThrow("Este arquivo não é um tema do QATools.");
    expect(() => parseThemeFile("null")).toThrow("Este arquivo não é um tema do QATools.");
  });

  it("recusa versão mais nova com orientação para atualizar", () => {
    expect(() => parseThemeFile(fileWith({ version: 2 }))).toThrow("O tema é da versão 2 do formato e esta extensão lê só a versão 1. Atualize o QATools.");
  });

  it("recusa versão ausente ou que não é número inteiro positivo", () => {
    expect(() => parseThemeFile(fileWith({ version: undefined }))).toThrow("O arquivo não informa uma versão de formato válida.");
    expect(() => parseThemeFile(fileWith({ version: "1" }))).toThrow("O arquivo não informa uma versão de formato válida.");
    expect(() => parseThemeFile(fileWith({ version: 0 }))).toThrow("O arquivo não informa uma versão de formato válida.");
  });

  it("recusa cores ausentes", () => {
    expect(() => parseThemeFile(fileWith({ colors: undefined }))).toThrow("O arquivo não traz as cores do tema.");
  });

  it("recusa cor que não é hexadecimal e diz qual é", () => {
    const content = fileWith({ colors: { background: "#fff8e7", text: "red", accent: "#0b5d8c", mark: "#ffd23f" } });
    expect(() => parseThemeFile(content)).toThrow("A cor Texto (red) não é um hexadecimal válido, como #1a2b3c.");
  });

  it("recusa cor faltando", () => {
    const content = fileWith({ colors: { background: "#fff8e7", text: "#2b2118", accent: "#0b5d8c" } });
    expect(() => parseThemeFile(content)).toThrow("A cor Marca-texto está faltando.");
  });

  it("encurta o valor inválido citado na mensagem", () => {
    const content = fileWith({ colors: { background: "x".repeat(200), text: "#2b2118", accent: "#0b5d8c", mark: "#ffd23f" } });
    let message = "";
    try {
      parseThemeFile(content);
    } catch (error) {
      message = error.message;
    }
    expect(message).toContain("A cor Fundo (xxxxxxxxxxxxxxxxxxxx…)");
    expect(message.length).toBeLessThan(120);
  });

  it("recusa nome que não é texto", () => {
    expect(() => parseThemeFile(fileWith({ name: { html: "<b>" } }))).toThrow("O nome do tema precisa ser um texto.");
  });
});

describe("theme-file - nome vindo de outra pessoa", () => {
  it("tira caracteres de controle e de direção de texto, junta espaços e limita o tamanho", () => {
    const imported = parseThemeFile(fileWith({ name: "  Tema\u0000 \u202Eruim\u2066\n\tde   verdade " + "a".repeat(80) }));
    expect(imported.name.startsWith("Tema ruim de verdade a")).toBe(true);
    expect([...imported.name]).toHaveLength(THEME_NAME_MAX_LENGTH);
    const codes = [...imported.name].map((char) => char.codePointAt(0));
    expect(codes.filter((code) => code < 0x20 || (code >= 0x202a && code <= 0x202e) || (code >= 0x2066 && code <= 0x2069))).toEqual([]);
  });

  it("mantém HTML como texto (o escape é de quem exibe)", () => {
    expect(parseThemeFile(fileWith({ name: "<img src=x onerror=alert(1)>" })).name).toBe("<img src=x onerror=alert(1)>");
  });

  it("sem nome, usa Tema importado", () => {
    expect(parseThemeFile(fileWith({ name: undefined })).name).toBe("Tema importado");
    expect(parseThemeFile(fileWith({ name: "   " })).name).toBe("Tema importado");
  });

  it("base desconhecida vira a base padrão (Escuro) sem recusar o tema", () => {
    expect(parseThemeFile(fileWith({ base: "tema-do-futuro" })).base).toBe("dark");
  });
});

describe("theme-file - contraste do tema importado segue a regra do personalizado", () => {
  it("texto entre 3:1 e 4,5:1 pode ser aplicado com aviso", () => {
    const imported = parseThemeFile(fileWith({ base: "dark", colors: { background: "#1b1f24", text: "#707780", accent: "#7aa2ff", mark: "#ffd23f" } }));
    const report = analyzeCustom(imported);
    expect(report.issues.map((issue) => issue.key)).toContain("text");
    expect(report.canSave).toBe(true);
  });

  it("texto abaixo de 3:1 é importado para prévia mas não pode ser aplicado", () => {
    const imported = parseThemeFile(fileWith({ colors: { background: "#ffffff", text: "#dddddd", accent: "#0b5d8c", mark: "#ffd23f" } }));
    expect(analyzeCustom(imported).canSave).toBe(false);
  });
});

describe("theme-file - o que exportar", () => {
  const media = { dark: true, moreContrast: false };

  it("com o personalizado ativo, exporta as cores e o nome dele", () => {
    expect(exportableTheme({ theme: "custom", custom: praia }, media)).toEqual(praia);
  });

  it("personalizado sem nome salvo recebe Tema personalizado", () => {
    const { name, ...semNome } = praia;
    expect(name).toBeTruthy();
    expect(exportableTheme({ theme: "custom", custom: semNome }, media).name).toBe("Tema personalizado");
  });

  it("com um tema pronto ativo, exporta as cores dele como personalizado, com o nome do tema", () => {
    expect(exportableTheme({ theme: "carbon", custom: praia }, media)).toEqual({ ...customFromTheme("carbon"), name: getTheme("carbon").name });
  });

  it("seguindo o sistema, exporta o tema que está na tela", () => {
    expect(exportableTheme({ theme: "system", custom: null }, { dark: false, moreContrast: true }))
      .toEqual({ ...customFromTheme("hc-light"), name: getTheme("hc-light").name });
  });
});
