import { describe, expect, it } from "vitest";
import { buildTemplateFields, FORM_TEMPLATES, getFormTemplate } from "../src/scripts/data/form-templates.js";
import { MAPPING_TYPES } from "../src/scripts/data/mapping-types.js";

describe("templates de formulário", () => {
  it("oferece os templates solicitados", () => {
    expect(FORM_TEMPLATES.map((template) => template.label)).toEqual([
      "Cadastro de cliente",
      "Cadastro de funcionário",
      "Checkout e-commerce",
      "Cadastro de veículo",
      "Cadastro de empresa"
    ]);
  });

  it("usa somente tipos mapeáveis nos templates", () => {
    const tipos = new Set(MAPPING_TYPES.map(([value]) => value));

    FORM_TEMPLATES.forEach((template) => {
      expect(template.fields.length).toBeGreaterThan(0);
      template.fields.forEach((field) => {
        expect(tipos.has(field.dataType), `${template.id}:${field.label}`).toBe(true);
        expect(field.label.trim().length).toBeGreaterThan(0);
      });
    });
  });

  it("gera campos sem seletor e prontos para mapeamento", () => {
    const fields = buildTemplateFields("cliente", { now: 123 });

    expect(fields).toHaveLength(9);
    expect(fields[0]).toEqual({
      label: "Nome completo",
      dataType: "name",
      selector: "",
      selectorStatus: "template",
      key: "cliente-0-123",
      fixed: false,
      fixedValue: ""
    });
    expect(new Set(fields.map((field) => field.key)).size).toBe(fields.length);
  });

  it("gera chaves únicas para aplicações em momentos diferentes", () => {
    const primeira = buildTemplateFields("empresa", { now: 1 });
    const segunda = buildTemplateFields("empresa", { now: 2 });
    const todas = new Set([...primeira, ...segunda].map((field) => field.key));

    expect(todas.size).toBe(primeira.length + segunda.length);
  });

  it("rejeita templates desconhecidos", () => {
    expect(getFormTemplate("inexistente")).toBeNull();
    expect(() => buildTemplateFields("inexistente")).toThrow(RangeError);
  });
});
