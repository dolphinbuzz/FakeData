// Conferência de documentos colados pelo QA (domínio puro, sem DOM).
// Os valores vêm de tests/document-validators.test.js, conferidos contra fontes externas.
import { describe, expect, it } from "vitest";
import {
  DOCUMENT_TYPES,
  VALIDATION_REASONS,
  analyzeDocument,
  describeDocumentCheck,
  detectDocumentTypes,
  formatDocument,
  unformatDocument,
  validateDocument
} from "../src/scripts/domain/document-check.js";

const { CPF, CNPJ, CNH, PIS, VOTER_ID, RENAVAM, VIN, PLATE, CARD, RG, STATE_REGISTRATION } = DOCUMENT_TYPES;

describe("validateDocument", () => {
  it("aceita CPF de referência com e sem máscara", () => {
    for (const raw of ["529.982.247-25", "52998224725", "  529 982 247 25 "]) {
      expect(validateDocument(CPF, raw)).toMatchObject({ valid: true, reason: VALIDATION_REASONS.VALID, value: "52998224725" });
    }
  });

  it("no CPF com o último dígito trocado, informa os dígitos esperados e os informados", () => {
    expect(validateDocument(CPF, "529.982.247-24")).toMatchObject({
      valid: false,
      reason: VALIDATION_REASONS.CHECK_DIGIT_MISMATCH,
      checkDigits: { expected: "25", informed: "24" }
    });
  });

  it("aceita o CNPJ alfanumérico da Receita em minúsculas e aponta o dígito esperado", () => {
    expect(validateDocument(CNPJ, "12.abc.345/01de-35")).toMatchObject({ valid: true, value: "12ABC34501DE35" });
    expect(validateDocument(CNPJ, "12.ABC.345/01DE-36")).toMatchObject({
      reason: VALIDATION_REASONS.CHECK_DIGIT_MISMATCH,
      checkDigits: { expected: "35", informed: "36" }
    });
    expect(validateDocument(CNPJ, "04.252.011/0001-10").valid).toBe(true);
  });

  it("confere CNH, PIS, título, Renavam e chassi com os valores de referência", () => {
    expect(validateDocument(CNH, "96300689842").valid).toBe(true);
    expect(validateDocument(CNH, "96300689843").checkDigits).toEqual({ expected: "42", informed: "43" });
    expect(validateDocument(PIS, "00639884962").valid).toBe(true);
    expect(validateDocument(PIS, "00639884963").checkDigits).toEqual({ expected: "2", informed: "3" });
    expect(validateDocument(VOTER_ID, "1023 8501 0671").valid).toBe(true);
    expect(validateDocument(VOTER_ID, "102385010672").checkDigits).toEqual({ expected: "71", informed: "72" });
    expect(validateDocument(RENAVAM, "00639884962").valid).toBe(true);
    expect(validateDocument(VIN, "1m8gdm9axkp042788").valid).toBe(true);
    expect(validateDocument(VIN, "1M8GDM9A0KP042788").checkDigits).toEqual({ expected: "X", informed: "0" });
  });

  it("aceita Renavam colado com pontuação, porque a pontuação é tirada antes de conferir", () => {
    expect(validateDocument(RENAVAM, "006.398.849-62")).toMatchObject({ valid: true, value: "00639884962" });
  });

  it("confere cartão pelo Luhn e placa só pelo formato", () => {
    expect(validateDocument(CARD, "4111 1111 1111 1111").valid).toBe(true);
    expect(validateDocument(CARD, "4111111111111112").checkDigits).toEqual({ expected: "1", informed: "2" });
    expect(validateDocument(PLATE, "abc-1234")).toMatchObject({ valid: true, value: "ABC1234" });
    expect(validateDocument(PLATE, "AB12345")).toMatchObject({ valid: false, reason: VALIDATION_REASONS.INVALID_FORMAT });
  });

  it("nunca diz que RG ou inscrição estadual são válidos: não há dígito para conferir", () => {
    expect(validateDocument(RG, "12.345.678-9")).toMatchObject({ valid: null, reason: VALIDATION_REASONS.NO_CHECK_DIGIT, value: "123456789" });
    expect(validateDocument(STATE_REGISTRATION, "110.042.490.114")).toMatchObject({ valid: null, reason: VALIDATION_REASONS.NO_CHECK_DIGIT });
  });

  it("explica tamanho, caracteres, repetição, vazio e tipo desconhecido", () => {
    expect(validateDocument(CPF, "5299822472")).toMatchObject({ reason: VALIDATION_REASONS.INVALID_LENGTH, length: 10, expectedLength: "11" });
    expect(validateDocument(CARD, "4111")).toMatchObject({ reason: VALIDATION_REASONS.INVALID_LENGTH, expectedLength: "12 a 19" });
    expect(validateDocument(CPF, "529.982.247-2A").reason).toBe(VALIDATION_REASONS.INVALID_CHARACTERS);
    expect(validateDocument(CNPJ, "12ABC34501DEAB").reason).toBe(VALIDATION_REASONS.INVALID_CHARACTERS);
    expect(validateDocument(PIS, "00000000000").reason).toBe(VALIDATION_REASONS.REPEATED_CHARACTERS);
    expect(validateDocument(CPF, "111.111.111-11").reason).toBe(VALIDATION_REASONS.REPEATED_CHARACTERS);
    expect(validateDocument(CPF, "   ")).toMatchObject({ valid: false, reason: VALIDATION_REASONS.EMPTY });
    expect(validateDocument(RG, "")).toMatchObject({ valid: false, reason: VALIDATION_REASONS.EMPTY });
    expect(validateDocument("passaporte", "123").reason).toBe(VALIDATION_REASONS.UNKNOWN_TYPE);
  });

  it("aponta só o dígito que diverge quando o outro está certo", () => {
    // Base do CPF de referência com os dois dígitos errados.
    expect(validateDocument(CPF, "52998224799").checkDigits).toEqual({ expected: "25", informed: "99" });
  });
});

describe("detectDocumentTypes", () => {
  it("lista todos os tipos em que o dígito fecha", () => {
    expect(detectDocumentTypes("00639884962")).toEqual([CPF, PIS, RENAVAM]);
    expect(detectDocumentTypes("529.982.247-25")).toEqual([CPF]);
    expect(detectDocumentTypes("96300689842")).toEqual([CNH]);
    expect(detectDocumentTypes("12.ABC.345/01DE-35")).toEqual([CNPJ]);
    expect(detectDocumentTypes("1M8GDM9AXKP042788")).toEqual([VIN]);
    expect(detectDocumentTypes("ABC1D23")).toEqual([PLATE]);
    expect(detectDocumentTypes("4111111111111111")).toEqual([CARD]);
  });

  it("não detecta RG nem inscrição estadual, que não têm dígito", () => {
    expect(detectDocumentTypes("12.345.678-9")).toEqual([]);
    expect(detectDocumentTypes("")).toEqual([]);
  });

  it("não confunde CNPJ ou título com cartão só porque o Luhn fecha por acaso", () => {
    // 14 e 12 dígitos ficam fora da detecção automática de cartão.
    expect(detectDocumentTypes("04.252.011/0001-10")).not.toContain(CARD);
    expect(detectDocumentTypes("102385010671")).not.toContain(CARD);
  });
});

describe("analyzeDocument", () => {
  it("no automático, usa o primeiro tipo válido e lista os demais", () => {
    const analysis = analyzeDocument("00639884962");
    expect(analysis.activeType).toBe(CPF);
    expect(analysis.validTypes).toEqual([CPF, PIS, RENAVAM]);
    expect(analysis.result.valid).toBe(true);
  });

  it("no automático, prefere o tipo cuja máscara bate com o que foi colado", () => {
    // Formatado como PIS (###.#####.##-#), o mesmo número fecha como CPF, PIS e Renavam.
    expect(analyzeDocument("006.39884.96-2").activeType).toBe(PIS);
  });

  it("no automático, sem tipo válido, confere pelo primeiro tipo com o mesmo formato", () => {
    const analysis = analyzeDocument("529.982.247-24");
    expect(analysis.validTypes).toEqual([]);
    expect(analysis.activeType).toBe(CPF);
    expect(analysis.candidates).toEqual([CPF, CNH, PIS, RENAVAM]);
    expect(analysis.result.checkDigits).toEqual({ expected: "25", informed: "24" });
  });

  it("no automático, sem formato conhecido, não escolhe tipo", () => {
    const analysis = analyzeDocument("12345");
    expect(analysis.activeType).toBeNull();
    expect(analysis.result.reason).toBe(VALIDATION_REASONS.UNKNOWN_TYPE);
  });

  it("com tipo escolhido, confere só como esse tipo", () => {
    const analysis = analyzeDocument("00639884962", RENAVAM);
    expect(analysis.mode).toBe(RENAVAM);
    expect(analysis.activeType).toBe(RENAVAM);
    expect(analysis.result.valid).toBe(true);
  });
});

describe("describeDocumentCheck", () => {
  it("diz 'Válido como CPF' para o CPF de referência", () => {
    expect(describeDocumentCheck(analyzeDocument("529.982.247-25"))).toMatchObject({ tone: "valid", message: "Válido como CPF" });
  });

  it("mostra o dígito esperado quando só o último diverge", () => {
    expect(describeDocumentCheck(analyzeDocument("529.982.247-24"))).toMatchObject({
      tone: "invalid",
      message: "Inválido como CPF: dígito verificador esperado 5"
    });
  });

  it("usa o plural quando os dois dígitos divergem", () => {
    expect(describeDocumentCheck(analyzeDocument("52998224799")).message)
      .toBe("Inválido como CPF: dígitos verificadores esperados 25");
  });

  it("na ambiguidade, lista todos os tipos válidos e explica como trocar", () => {
    const description = describeDocumentCheck(analyzeDocument("00639884962"));
    expect(description.message).toBe("Válido como CPF, PIS e Renavam");
    expect(description.detail).toContain("Conferir como");
  });

  it("para RG e inscrição estadual diz 'sem validação de dígito', nunca 'válido'", () => {
    for (const type of [RG, STATE_REGISTRATION]) {
      const description = describeDocumentCheck(analyzeDocument("123456789", type));
      expect(description.tone).toBe("neutral");
      expect(description.message).toMatch(/sem validação de dígito$/);
      expect(description.message).not.toMatch(/válid/i);
    }
  });

  it("explica tamanho, caracteres, repetição, formato e chassi", () => {
    expect(describeDocumentCheck(analyzeDocument("5299822472", CPF)).message).toBe("Inválido como CPF: precisa de 11 dígitos, tem 10");
    expect(describeDocumentCheck(analyzeDocument("ABC", VIN)).message).toBe("Inválido como chassi: precisa de 17 caracteres, tem 3");
    expect(describeDocumentCheck(analyzeDocument("52998224A25", CPF)).message).toBe("Inválido como CPF: há caracteres que esse documento não aceita");
    expect(describeDocumentCheck(analyzeDocument("11111111111", CPF)).message).toBe("Inválido como CPF: todos os caracteres são iguais");
    expect(describeDocumentCheck(analyzeDocument("AB12345", PLATE)).message).toBe("Inválido como placa: use o padrão ABC1234 ou ABC1D23");
    expect(describeDocumentCheck(analyzeDocument("1M8GDM9A0KP042788")).message).toBe("Inválido como chassi: dígito verificador esperado X");
  });

  it("explica que a placa não tem dígito e que alguns tipos não têm máscara", () => {
    expect(describeDocumentCheck(analyzeDocument("ABC1D23")).detail).toContain("só o formato");
    expect(describeDocumentCheck(analyzeDocument("96300689842")).detail).toContain("não tem máscara");
  });

  it("sugere escolher o tipo quando não reconhece o formato", () => {
    expect(describeDocumentCheck(analyzeDocument("12345"))).toMatchObject({
      tone: "neutral",
      message: "Tipo não reconhecido"
    });
  });

  it("no automático inválido com mais de um formato possível, diz como foi conferido", () => {
    expect(describeDocumentCheck(analyzeDocument("529.982.247-24")).detail).toContain("Conferido como CPF");
  });

  it("fica em silêncio com a entrada vazia", () => {
    expect(describeDocumentCheck(analyzeDocument(""))).toEqual({ tone: "idle", message: "", detail: "" });
  });
});

describe("formatDocument e unformatDocument", () => {
  it("põe e tira a máscara do CPF", () => {
    expect(formatDocument(CPF, "52998224725")).toBe("529.982.247-25");
    expect(unformatDocument(CPF, "529.982.247-25")).toBe("52998224725");
  });

  it("no CNPJ alfanumérico, 'sem máscara' não deixa pontuação", () => {
    expect(formatDocument(CNPJ, "12abc34501de35")).toBe("12.ABC.345/01DE-35");
    expect(unformatDocument(CNPJ, "12.ABC.345/01DE-35")).toBe("12ABC34501DE35");
  });

  it("aplica as máscaras de PIS, título, cartão, placa antiga e RG", () => {
    expect(formatDocument(PIS, "00639884962")).toBe("006.39884.96-2");
    expect(formatDocument(VOTER_ID, "102385010671")).toBe("1023 8501 0671");
    expect(formatDocument(CARD, "4111111111111111")).toBe("4111 1111 1111 1111");
    expect(formatDocument(CARD, "378282246310005")).toBe("3782 8224 6310 005");
    expect(formatDocument(PLATE, "abc1234")).toBe("ABC-1234");
    expect(formatDocument(PLATE, "ABC1D23")).toBe("ABC1D23");
    expect(formatDocument(RG, "123456789")).toBe("12.345.678-9");
  });

  it("mantém sem pontuação os tipos sem máscara oficial", () => {
    expect(formatDocument(RENAVAM, "006.398.849-62")).toBe("00639884962");
    expect(formatDocument(CNH, "96300689842")).toBe("96300689842");
    expect(formatDocument(VIN, "1m8gdm9axkp042788")).toBe("1M8GDM9AXKP042788");
    expect(formatDocument(STATE_REGISTRATION, "110.042.490.114")).toBe("110042490114");
    expect(formatDocument(RG, "1234567")).toBe("1234567");
  });

  it("não inventa máscara quando o tamanho ou os caracteres não batem", () => {
    expect(formatDocument(CPF, "5299822472")).toBeNull();
    expect(formatDocument(CPF, "")).toBeNull();
    expect(formatDocument(PLATE, "AB12345")).toBeNull();
    expect(formatDocument("passaporte", "123")).toBeNull();
  });

  it("'sem máscara' tira espaços, pontos, traços e barras de qualquer entrada", () => {
    expect(unformatDocument(null, " 1023 8501-0671 ")).toBe("102385010671");
    expect(unformatDocument(PLATE, "abc-1234")).toBe("ABC1234");
    expect(unformatDocument(CPF, null)).toBe("");
  });
});
