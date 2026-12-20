import { describe, expect, it, vi } from "vitest";
import { MAPPING_TYPES } from "../src/scripts/data/mapping-types.js";
import {
  createGeneratorData,
  generateMappedValue,
  gerarCambio,
  gerarCombustivel,
  gerarDataFabricacao,
  gerarDataLicenciamento,
  gerarDpvat,
  gerarIpva,
  gerarMotorizacao,
  gerarPortas,
  gerarQuilometragem,
  gerarSeguro,
  gerarValorFipe
} from "../src/scripts/generators.js";

const estado = { sigla: "SP", nome: "São Paulo", cidades: ["São Paulo"], ddds: ["11"] };

function contexto(catalogo) {
  return createGeneratorData({
    getState: () => estado,
    getVehicleCatalog: () => catalogo || []
  }).vehicle.context();
}

describe("veículo - geradores", () => {
  it("gera combustível coerente com o modelo", () => {
    expect(gerarCombustivel({ marca: "BYD", modelo: "Dolphin" })).toBe("Elétrico");
    expect(gerarCombustivel({ marca: "Ford", modelo: "Ranger" })).toBe("Diesel");
    expect(["Gasolina", "Etanol", "Flex", "Diesel"]).toContain(gerarCombustivel({ marca: "Toyota", modelo: "Corolla" }));
  });

  it("gera câmbio, portas e motorização", () => {
    expect(["Manual", "Automático", "CVT"]).toContain(gerarCambio());
    expect([2, 3, 4, 5]).toContain(gerarPortas());
    expect(["1.0", "1.3", "1.4", "1.6", "2.0"]).toContain(gerarMotorizacao({ marca: "Fiat", modelo: "Argo" }));
    expect(gerarMotorizacao({ marca: "BYD", modelo: "Dolphin" })).toBe("Elétrico");
    expect(["2.0", "2.5", "3.0"]).toContain(gerarMotorizacao({ marca: "Jeep", modelo: "Compass" }));
  });

  it("gera quilometragem compatível com a idade do veículo", () => {
    const novo = gerarQuilometragem(new Date().getFullYear());
    const antigo = gerarQuilometragem(new Date().getFullYear() - 5);

    expect(novo).toMatch(/^[\d.]+ km$/);
    expect(antigo).toMatch(/^[\d.]+ km$/);
    expect(Number(antigo.replace(/\D/g, ""))).toBeGreaterThan(Number(novo.replace(/\D/g, "")));
    expect(gerarQuilometragem(undefined)).toMatch(/ km$/);
  });

  it("gera valor FIPE, IPVA, DPVAT e seguro formatados", () => {
    const fipe = gerarValorFipe({ marca: "Toyota", modelo: "Corolla", ano: 2024 });
    const ipva = gerarIpva(fipe);

    expect(fipe).toMatch(/^R\$ [\d.]+,\d{2}$/);
    expect(ipva).toMatch(/^R\$ [\d.]+,\d{2}$/);
    const valorFipe = Number(fipe.replace(/\D/g, "")) / 100;
    const valorIpva = Number(ipva.replace(/\D/g, "")) / 100;
    expect(valorIpva).toBe(Math.round(valorFipe * 0.04));
    expect(gerarIpva("")).toMatch(/^R\$ /);
    expect(gerarDpvat()).toMatch(/^R\$ [\d.]+,\d{2}$/);
    expect(gerarSeguro()).toMatch(/^R\$ [\d.]+,\d{2}$/);
  });

  it("gera datas de fabricação e primeiro licenciamento", () => {
    expect(gerarDataFabricacao(2024)).toMatch(/^\d{2}\/\d{2}\/2024$/);
    expect(gerarDataLicenciamento(2024)).toMatch(/^\d{2}\/\d{2}\/\d{4}$/);
    expect(gerarDataFabricacao()).toMatch(/^\d{2}\/\d{2}\/\d{4}$/);
  });

  it("mantém os novos campos coerentes no contexto do veículo", () => {
    const ctx = contexto();
    const data = createGeneratorData({ getState: () => estado, getVehicleCatalog: () => [] });
    const values = Object.fromEntries(data.vehicle.fields.map(([label, create]) => [label, create(ctx)]));

    expect(values["Combustível"]).toBe(ctx.combustivel);
    expect(values["Câmbio"]).toBe(ctx.cambio);
    expect(values.Portas).toBe(String(ctx.portas));
    expect(values["Valor FIPE"]).toBe(ctx.valorFipe);
    expect(values.IPVA).toBe(ctx.ipva);
    expect(values.DPVAT).toBe(ctx.dpvat);
    expect(values.Seguro).toBe(ctx.seguro);
    expect(values["Data de fabricação"]).toBe(ctx.fabricacao);
    expect(values["Primeiro licenciamento"]).toBe(ctx.licenciamento);
  });

  it("usa combustível e motorização elétricos para o catálogo BYD", () => {
    // BYD é a última marca do catálogo combinado: 0,999 a sorteia.
    vi.spyOn(Math, "random").mockReturnValue(0.999);
    const ctx = contexto([{ marca: "BYD", modelos: ["Dolphin"] }]);
    vi.restoreAllMocks();

    expect(ctx.marca).toBe("BYD");
    expect(ctx.combustivel).toBe("Elétrico");
    expect(ctx.motorizacao).toBe("Elétrico");
  });

  it("mapeia todos os novos tipos de veículo", () => {
    const vehicleContext = { marca: "Toyota", modelo: "Corolla", ano: 2024 };
    const esperado = {
      fuel: /^(Gasolina|Etanol|Flex|Diesel|Elétrico)$/,
      transmission: /^(Manual|Automático|CVT)$/,
      doors: /^[2-5]$/,
      engine: /^\d\.\d$|^Elétrico$/,
      mileage: /^[\d.]+ km$/,
      fipeValue: /^R\$ /,
      manufactureDate: /^\d{2}\/\d{2}\/2024$/,
      firstLicenseDate: /^\d{2}\/\d{2}\/\d{4}$/,
      ipva: /^R\$ /,
      dpvat: /^R\$ /,
      insurance: /^R\$ /
    };

    Object.entries(esperado).forEach(([type, pattern]) => {
      expect(String(generateMappedValue(type, undefined, "", { vehicleContext }))).toMatch(pattern);
    });
    expect(MAPPING_TYPES.some(([value]) => value === "fuel")).toBe(true);
    expect(MAPPING_TYPES.some(([value]) => value === "insurance")).toBe(true);
    expect(MAPPING_TYPES.some(([value]) => value === "mileage")).toBe(true);
  });
});
