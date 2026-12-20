import { describe, expect, it } from "vitest";
import {
  addVehicleModel,
  buildVehicleCatalogView,
  DEFAULT_MODEL_YEARS,
  DEFAULT_VEHICLE_CATALOG,
  normalizeVehicleCatalog,
  pickVehicle,
  removeVehicleBrand,
  removeVehicleModel,
  renameVehicleBrand,
  renameVehicleModel
} from "../src/scripts/data/vehicle-catalog.js";

describe("catálogo de veículos", () => {
  it("mantém vários modelos vinculados a uma única marca", () => {
    const catalog = addVehicleModel(addVehicleModel([], "Ford", "Ranger"), "Ford", "Ka");
    expect(catalog).toEqual([{ marca: "Ford", modelos: ["Ranger", "Ka"] }]);
    expect(addVehicleModel(catalog, "ford", "ranger")).toEqual(catalog);
  });

  it("normaliza dados inválidos, duplicados e formatos legados", () => {
    expect(normalizeVehicleCatalog([
      { brand: " Fiat ", models: ["Argo", "Argo", " "] },
      { marca: "", modelos: ["Ignorado"] },
      { marca: "Fiat", modelos: ["Mobi"] }
    ])).toEqual([{ marca: "Fiat", modelos: ["Argo"] }]);
  });

  it("seleciona um modelo somente da marca selecionada", () => {
    const result = pickVehicle([{ marca: "Ford", modelos: ["Ranger", "Ka"] }], (items) => items[0]);
    expect(result).toMatchObject({ marca: "Ford", modelo: "Ranger" });
    expect(pickVehicle([], (items) => items[0])).toMatchObject({
      marca: DEFAULT_VEHICLE_CATALOG[0].marca,
      modelo: DEFAULT_VEHICLE_CATALOG[0].modelos[0]
    });
  });

  it("inclui o ano dentro da faixa do modelo default", () => {
    const result = pickVehicle([], (items) => items[0]);
    const [primeiroAno, ultimoAno] = DEFAULT_MODEL_YEARS["toyota|corolla"];

    expect(Number.isInteger(result.ano)).toBe(true);
    expect(result.ano).toBeGreaterThanOrEqual(primeiroAno);
    expect(result.ano).toBeLessThanOrEqual(ultimoAno);
  });

  it("mantém ano indefinido para catálogo customizado sem faixa conhecida", () => {
    const result = pickVehicle([{ marca: "Marca X", modelos: ["Modelo Y"] }], (items) => items[0]);

    expect(result).toMatchObject({ marca: "Marca X", modelo: "Modelo Y" });
    expect(result.ano).toBeUndefined();
  });

  it("mapeia faixas de anos para todos os modelos default com chave normalizada", () => {
    const defaultModels = DEFAULT_VEHICLE_CATALOG.flatMap(({ marca, modelos }) =>
      modelos.map((modelo) => ({ marca, modelo })));

    expect(Object.keys(DEFAULT_MODEL_YEARS)).toHaveLength(defaultModels.length);
    for (const { marca, modelo } of defaultModels) {
      const key = `${marca}|${modelo}`.toLocaleLowerCase();
      const [primeiroAno, ultimoAno] = DEFAULT_MODEL_YEARS[key];
      expect(Number.isInteger(primeiroAno)).toBe(true);
      expect(Number.isInteger(ultimoAno)).toBe(true);
      expect(ultimoAno).toBeGreaterThanOrEqual(primeiroAno);
    }
  });

  it("permite editar e excluir marcas e modelos", () => {
    let catalog = [{ marca: "Ford", modelos: ["Ka", "Ranger"] }];
    catalog = renameVehicleBrand(catalog, "Ford", "Ford Brasil");
    catalog = renameVehicleModel(catalog, "Ford Brasil", "Ka", "Ka Sedan");
    expect(removeVehicleModel(catalog, "Ford Brasil", "Ranger")).toEqual([
      { marca: "Ford Brasil", modelos: ["Ka Sedan"] }
    ]);
    expect(removeVehicleBrand(catalog, "Ford Brasil")).toEqual([]);
  });

  it("rejeita marca ou modelo vazio", () => {
    expect(() => addVehicleModel([], "", "Ka")).toThrow("Informe uma marca.");
    expect(() => addVehicleModel([], "Ford", "")).toThrow("Informe um modelo.");
  });

  it("rejeita renomeação de marca para nome já existente", () => {
    const catalog = [
      { marca: "Ford", modelos: ["Ka"] },
      { marca: "Chevrolet", modelos: ["Onix"] }
    ];
    expect(() => renameVehicleBrand(catalog, "Ford", "Chevrolet")).toThrow("Essa marca já está cadastrada.");
  });

  it("rejeita renomeação de modelo para nome já existente na marca", () => {
    const catalog = [{ marca: "Ford", modelos: ["Ka", "Ranger"] }];
    expect(() => renameVehicleModel(catalog, "Ford", "Ka", "Ranger")).toThrow("Esse modelo já está cadastrado para a marca.");
  });

  it("retorna catálogo atual se marca não existe ao renomear", () => {
    const catalog = [{ marca: "Ford", modelos: ["Ka"] }];
    expect(renameVehicleBrand(catalog, "Chevrolet", "Ford")).toEqual(catalog);
    expect(renameVehicleModel(catalog, "Chevrolet", "Onix", "Ka")).toEqual(catalog);
  });

  it("retorna lista vazia para valores que não são array", () => {
    expect(normalizeVehicleCatalog(null)).toEqual([]);
    expect(normalizeVehicleCatalog(undefined)).toEqual([]);
    expect(normalizeVehicleCatalog("Ford")).toEqual([]);
  });

  it("ignora modelos não-array e valores vazios", () => {
    expect(normalizeVehicleCatalog([
      { marca: "Ford", modelos: "Ka" },
      { marca: "Fiat", models: [null, "", "  ", "Argo"] }
    ])).toEqual([
      { marca: "Ford", modelos: [] },
      { marca: "Fiat", modelos: ["Argo"] }
    ]);
  });

  it("remove modelo somente da marca informada", () => {
    const catalog = [
      { marca: "Ford", modelos: ["Ka", "Ranger"] },
      { marca: "Fiat", modelos: ["Argo"] }
    ];
    expect(removeVehicleModel(catalog, "Ford", "Ka")).toEqual([
      { marca: "Ford", modelos: ["Ranger"] },
      { marca: "Fiat", modelos: ["Argo"] }
    ]);
  });

  it("rejeita nomes vazios ao renomear marca ou modelo", () => {
    const catalog = [{ marca: "Ford", modelos: ["Ka"] }];
    expect(() => renameVehicleBrand(catalog, "Ford", "")).toThrow("Informe uma marca.");
    expect(() => renameVehicleModel(catalog, "Ford", "Ka", "")).toThrow("Informe um modelo.");
  });
});

describe("visão do catálogo de veículos (modal)", () => {
  it("sem catálogo personalizado lista todas as marcas padrão em ordem alfabética e só leitura", () => {
    const view = buildVehicleCatalogView([]);
    expect(view.map((entry) => entry.marca)).toEqual(
      DEFAULT_VEHICLE_CATALOG.map((entry) => entry.marca).sort((a, b) => a.localeCompare(b, "pt-BR"))
    );
    expect(view[0]).toEqual({ marca: "BYD", origin: "default", modelos: [{ nome: "Dolphin", origin: "default" }] });
    expect(view.every((entry) => entry.origin === "default")).toBe(true);
  });

  it("mescla marcas personalizadas às padrão, ordenando com localeCompare pt-BR", () => {
    const view = buildVehicleCatalogView([
      { marca: "Óptima", modelos: ["X"] },
      { marca: "agrale", modelos: ["Marruá"] }
    ]);
    const names = view.map((entry) => entry.marca);
    expect(names.indexOf("agrale")).toBe(0);
    expect(names.indexOf("Óptima")).toBe(names.indexOf("Nissan") + 1);
    expect(view.find((entry) => entry.marca === "agrale")).toEqual({
      marca: "agrale", origin: "custom", modelos: [{ nome: "Marruá", origin: "custom" }]
    });
  });

  it("modelos do usuário numa marca padrão aparecem junto dela, com a grafia padrão da marca", () => {
    const view = buildVehicleCatalogView([{ marca: "toyota", modelos: ["Etios", "corolla"] }]);
    const toyota = view.filter((entry) => entry.marca.toLocaleLowerCase() === "toyota");
    expect(toyota).toEqual([{
      marca: "Toyota",
      origin: "default",
      modelos: [
        // Modelo salvo pelo usuário continua removível, mesmo repetindo um padrão.
        { nome: "corolla", origin: "custom" },
        { nome: "Etios", origin: "custom" }
      ]
    }]);
  });

  it("modelos padrão vêm antes dos personalizados e não se repetem", () => {
    const view = buildVehicleCatalogView([{ marca: "Ford", modelos: ["Ka"] }]);
    expect(view.find((entry) => entry.marca === "Ford").modelos).toEqual([
      { nome: "Ranger", origin: "default" },
      { nome: "Ka", origin: "custom" }
    ]);
  });
});
