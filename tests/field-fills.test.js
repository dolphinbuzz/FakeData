import { describe, expect, it } from "vitest";
import { findConfirmationSource, isConfirmationField } from "../src/scripts/domain/confirmation-fields.js";
import { resolveFieldFills } from "../src/scripts/domain/field-value.js";

const field = (selector, label, dataType, extra = {}) => ({
  selector, label, dataType, inputType: dataType === "password" ? "password" : "text", ...extra
});

describe("isConfirmationField", () => {
  it.each([
    "Confirmar senha", "Confirme seu e-mail", "Confirmação de senha", "Repita a senha",
    "Repetir e-mail", "Digite a senha novamente", "Redigite o e-mail", "Confirm password", "Re-enter email"
  ])("reconhece %s", (label) => {
    expect(isConfirmationField(field("#x", label, "password"))).toBe(true);
  });

  it("reconhece pelo seletor quando o rótulo não diz", () => {
    expect(isConfirmationField(field("#confirmPassword", "Senha", "password"))).toBe(true);
    expect(isConfirmationField(field('[name="password_confirmation"]', "Senha", "password"))).toBe(true);
  });

  it("ignora campos comuns, checkbox e texto genérico", () => {
    expect(isConfirmationField(field("#senha", "Senha", "password"))).toBe(false);
    expect(isConfirmationField(field("#termos", "Confirmo que li os termos", "text", { inputType: "checkbox" }))).toBe(false);
    expect(isConfirmationField(field("#codigo", "Confirme o código", "text"))).toBe(false);
    expect(isConfirmationField(null)).toBe(false);
  });
});

describe("findConfirmationSource", () => {
  const senha = field("#senha", "Senha", "password");
  const confirmar = field("#confirmar", "Confirmar senha", "password");
  const email = field("#email", "E-mail", "email");

  it("acha o campo de mesmo tipo que não é confirmação, o anterior mais próximo primeiro", () => {
    const outraSenha = field("#senha-antiga", "Senha atual", "password");
    expect(findConfirmationSource([outraSenha, email, senha, confirmar], confirmar)).toBe(senha);
  });

  it("aceita a origem depois da confirmação quando não há antes", () => {
    expect(findConfirmationSource([confirmar, email, senha], confirmar)).toBe(senha);
  });

  it("usa o tipo inferido quando o tipo é auto", () => {
    const auto = field("#confirmar", "Confirmar e-mail", "auto", { inferredType: "email" });
    expect(findConfirmationSource([email, auto], auto)).toBe(email);
  });

  it("devolve null sem origem ou quando o campo não é confirmação", () => {
    expect(findConfirmationSource([email, confirmar], confirmar)).toBeNull();
    expect(findConfirmationSource([senha, confirmar], senha)).toBeNull();
  });
});

describe("resolveFieldFills", () => {
  let counter;
  const options = (extra = {}) => {
    counter = 0;
    return {
      pickShared: (type) => `shared-${type}`,
      generateOwn: (type) => `own-${type}-${++counter}`,
      ...extra
    };
  };

  it("repete o valor do registro em campos do mesmo tipo", () => {
    const fields = [field("#cpf", "CPF titular", "cpf"), field("#cpf2", "CPF", "cpf")];
    expect(resolveFieldFills(fields, options())).toEqual(["shared-cpf", "shared-cpf"]);
  });

  it("gera valor próprio no campo marcado com Valor próprio", () => {
    const fields = [field("#cpf", "CPF titular", "cpf"), field("#cpf2", "CPF cônjuge", "cpf", { ownValue: true })];
    expect(resolveFieldFills(fields, options())).toEqual(["shared-cpf", "own-cpf-1"]);
  });

  it("mantém o valor do campo fixado", () => {
    const fields = [field("#cpf", "CPF", "cpf", { fixed: true, fixedValue: "529.982.247-25" }), field("#cpf2", "CPF", "cpf")];
    expect(resolveFieldFills(fields, options())).toEqual(["529.982.247-25", "shared-cpf"]);
  });

  it("gera um valor por campo quando a opção está desligada", () => {
    const fields = [field("#cpf", "CPF titular", "cpf"), field("#cpf2", "CPF cônjuge", "cpf")];
    expect(resolveFieldFills(fields, options({ sameValueByType: false }))).toEqual(["own-cpf-1", "own-cpf-2"]);
  });

  it("copia a origem nas confirmações mesmo com a opção desligada", () => {
    const fields = [field("#confirmar", "Confirmar senha", "password"), field("#senha", "Senha", "password")];
    expect(resolveFieldFills(fields, options({ sameValueByType: false }))).toEqual(["own-password-1", "own-password-1"]);
  });

  it("copia o valor fixado da origem na confirmação", () => {
    const fields = [
      field("#senha", "Senha", "password", { fixed: true, fixedValue: "Fixa@123" }),
      field("#confirmar", "Confirmar senha", "password")
    ];
    expect(resolveFieldFills(fields, options())).toEqual(["Fixa@123", "Fixa@123"]);
  });

  it("deixa a confirmação com Valor próprio gerar o dela", () => {
    const fields = [field("#senha", "Senha", "password"), field("#confirmar", "Confirmar senha", "password", { ownValue: true })];
    expect(resolveFieldFills(fields, options())).toEqual(["shared-password", "own-password-1"]);
  });
});
