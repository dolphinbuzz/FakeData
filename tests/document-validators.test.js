// Validadores de documentos conferidos contra valores de referência externos.
//
// Os demais testes geram um documento e o validam com o validador do mesmo
// módulo: se o algoritmo estiver errado nos dois lados, o teste continua verde.
// Aqui os valores esperados vêm de fontes independentes do código.
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cnpj,
  cpf,
  gerarChassi,
  gerarCnh,
  gerarIp,
  gerarRenavam,
  gerarTituloEleitor,
  validarChassi,
  validarCNPJ,
  validarCnh,
  validarCPF,
  validarRenavam,
  validarTituloEleitor
} from "../src/scripts/generators.js";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("CPF", () => {
  it("aceita CPF real de referência e rejeita dígito alterado", () => {
    expect(validarCPF("529.982.247-25")).toBe(true);
    expect(validarCPF("52998224725")).toBe(true);
    expect(validarCPF("529.982.247-24")).toBe(false);
  });

  it("nunca gera CPF com todos os dígitos iguais", () => {
    vi.spyOn(Math, "random").mockReturnValue(0);
    const gerado = cpf(false);
    expect(gerado).not.toBe("00000000000");
    expect(validarCPF(gerado)).toBe(true);
  });
});

describe("CNPJ", () => {
  it("aceita CNPJ numérico de referência", () => {
    expect(validarCNPJ("04.252.011/0001-10")).toBe(true);
    expect(validarCNPJ("04.252.011/0001-11")).toBe(false);
  });

  it("aceita o exemplo alfanumérico publicado pela Receita Federal", () => {
    expect(validarCNPJ("12.ABC.345/01DE-35")).toBe(true);
    expect(validarCNPJ("12.ABC.345/01DE-36")).toBe(false);
  });

  it("rejeita sequências de um único caractere repetido", () => {
    expect(validarCNPJ("00.000.000/0000-00")).toBe(false);
    expect(validarCNPJ("11.111.111/1111-11")).toBe(false);
  });

  it("nunca gera CNPJ com todos os caracteres iguais", () => {
    vi.spyOn(Math, "random").mockReturnValue(0);
    const gerado = cnpj(false);
    expect(gerado).not.toBe("00000000000000");
    expect(validarCNPJ(gerado)).toBe(true);
  });
});

describe("Renavam", () => {
  // Portaria DENATRAN 27/2013: 11 dígitos numéricos; DV módulo 11 com pesos
  // 3,2,9,8,7,6,5,4,3,2 sobre os 10 primeiros (resto 0 ou 1 → 0).
  it("aceita Renavam de referência e exige só dígitos, sem pontuação", () => {
    expect(validarRenavam("00639884962")).toBe(true);
    expect(validarRenavam("00639884963")).toBe(false);
    expect(validarRenavam("006.398.849-62")).toBe(false);
    expect(validarRenavam("0063988496-2")).toBe(false);
    expect(validarRenavam("639884962")).toBe(false);
  });

  it("rejeita sequências de um único dígito repetido", () => {
    expect(validarRenavam("00000000000")).toBe(false);
  });

  it("nunca gera Renavam com todos os dígitos iguais", () => {
    vi.spyOn(Math, "random").mockReturnValue(0);
    const gerado = gerarRenavam();
    expect(gerado).not.toBe("00000000000");
    expect(validarRenavam(gerado)).toBe(true);
  });
});

describe("Título de eleitor", () => {
  // DV1: 8 dígitos sequenciais × pesos 2..9, mod 11 (10 → 0).
  // DV2: código da UF (2 dígitos) e DV1 × pesos 7, 8, 9, mod 11 (10 → 0).
  // SP (01) e MG (02): resto 0 vira 1 em ambos os dígitos.
  it("aceita título de referência (UF 06)", () => {
    expect(validarTituloEleitor("1023 8501 0671")).toBe(true);
    expect(validarTituloEleitor("102385010672")).toBe(false);
  });

  it("aplica a exceção de SP e MG quando o resto é zero", () => {
    expect(validarTituloEleitor("100000010116")).toBe(true);
    expect(validarTituloEleitor("100000010106")).toBe(false);
    expect(validarTituloEleitor("100000010604")).toBe(true);
  });

  it("gera títulos que passam no algoritmo oficial", () => {
    const sp = { sigla: "SP" };
    for (let i = 0; i < 200; i += 1) {
      expect(validarTituloEleitor(gerarTituloEleitor(sp))).toBe(true);
      expect(validarTituloEleitor(gerarTituloEleitor())).toBe(true);
    }
  });

  it("usa o código da UF informada nas posições 9 e 10", () => {
    const numero = gerarTituloEleitor({ sigla: "CE" }).replace(/\D/g, "");
    expect(numero.slice(8, 10)).toBe("07");
  });
});

describe("CNH", () => {
  // Valores válidos da suíte de testes de github.com/phenpessoa/br (cnh_test.go).
  it("aceita números de registro de referência", () => {
    expect(validarCnh("96300689842")).toBe(true);
    expect(validarCnh("74510118051")).toBe(true);
    expect(validarCnh("93826104830")).toBe(true);
  });

  it("rejeita dígitos verificadores errados, tamanho errado e repetições", () => {
    expect(validarCnh("96300689852")).toBe(false);
    expect(validarCnh("96300689843")).toBe(false);
    expect(validarCnh("123")).toBe(false);
    expect(validarCnh("00000000000")).toBe(false);
    expect(validarCnh(undefined)).toBe(false);
  });

  it("gera números de registro com dígitos verificadores válidos", () => {
    for (let i = 0; i < 200; i += 1) {
      expect(validarCnh(gerarCnh().numero)).toBe(true);
    }
  });
});

describe("Chassi (VIN)", () => {
  it("aceita VIN de referência (ISO 3779, dígito na posição 9)", () => {
    expect(validarChassi("1M8GDM9AXKP042788")).toBe(true);
    expect(validarChassi("1M8GDM9A0KP042788")).toBe(false);
  });

  it("gera chassis com dígito verificador válido e prefixo brasileiro", () => {
    for (let i = 0; i < 200; i += 1) {
      const chassi = gerarChassi();
      expect(chassi.startsWith("9BW")).toBe(true);
      expect(validarChassi(chassi)).toBe(true);
    }
  });
});

describe("IPv4", () => {
  it("gera octetos de host entre 1 e 254", () => {
    for (let i = 0; i < 200; i += 1) {
      const octetos = gerarIp("ipv4").split(".").map(Number);
      expect(octetos).toHaveLength(4);
      octetos.forEach((octeto) => {
        expect(octeto).toBeGreaterThanOrEqual(1);
        expect(octeto).toBeLessThanOrEqual(254);
      });
    }
  });
});
