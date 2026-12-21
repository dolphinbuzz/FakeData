export const DEFAULT_VEHICLE_CATALOG = [
  { marca: "Toyota", modelos: ["Corolla"] },
  { marca: "Volkswagen", modelos: ["T-Cross"] },
  { marca: "Chevrolet", modelos: ["Onix"] },
  { marca: "Honda", modelos: ["Civic"] },
  { marca: "Fiat", modelos: ["Argo"] },
  { marca: "Hyundai", modelos: ["HB20"] },
  { marca: "Nissan", modelos: ["Kicks"] },
  { marca: "Renault", modelos: ["Kwid"] },
  { marca: "Ford", modelos: ["Ranger"] },
  { marca: "Jeep", modelos: ["Compass"] },
  { marca: "Kia", modelos: ["Sportage"] },
  { marca: "BYD", modelos: ["Dolphin"] }
];

// P2: faixas de anos plausíveis (fabricação/modelo) por modelo default.
// Chave normalizada "marca|modelo" em minúsculas; o catálogo em si não muda de formato.
export const DEFAULT_MODEL_YEARS = {
  "toyota|corolla": [2020, 2026],
  "volkswagen|t-cross": [2020, 2026],
  "chevrolet|onix": [2020, 2026],
  "honda|civic": [2022, 2026],
  "fiat|argo": [2018, 2026],
  "hyundai|hb20": [2020, 2026],
  "nissan|kicks": [2020, 2026],
  "renault|kwid": [2018, 2026],
  "ford|ranger": [2020, 2026],
  "jeep|compass": [2017, 2026],
  "kia|sportage": [2022, 2026],
  "byd|dolphin": [2023, 2026]
};

export function normalizeVehicleCatalog(value) {
  if (!Array.isArray(value)) return [];
  const brands = [];
  const seenBrands = new Set();
  value.forEach((entry) => {
    const marca = String(entry && (entry.marca || entry.brand) || "").trim();
    if (!marca) return;
    const brandKey = marca.toLocaleLowerCase();
    if (seenBrands.has(brandKey)) return;
    const modelos = Array.isArray(entry.modelos || entry.models) ? entry.modelos || entry.models : [];
    const uniqueModels = [...new Map(modelos
      .map((model) => String(model || "").trim())
      .filter(Boolean)
      .map((model) => [model.toLocaleLowerCase(), model])).values()];
    seenBrands.add(brandKey);
    brands.push({ marca, modelos: uniqueModels });
  });
  return brands;
}

// Visão de leitura do modal "Cadastrar Marca x Modelo": junta o catálogo padrão e o do
// usuário por marca (sem diferenciar maiúsculas), em ordem alfabética pt-BR.
// Uma marca que existe no padrão é "default" (só leitura) e mantém a grafia padrão; os
// modelos salvos pelo usuário são "custom" (editáveis), mesmo quando repetem um modelo
// padrão, para que o usuário sempre consiga tirá-los do catálogo salvo.
// Só serve para exibição; a geração usa mergeVehicleCatalogs, com a mesma junção por marca.
export function buildVehicleCatalogView(customCatalog) {
  const byKey = new Map();
  normalizeVehicleCatalog(DEFAULT_VEHICLE_CATALOG).forEach((entry) => {
    byKey.set(entry.marca.toLocaleLowerCase(), {
      marca: entry.marca,
      origin: "default",
      modelos: entry.modelos.map((nome) => ({ nome, origin: "default" }))
    });
  });
  normalizeVehicleCatalog(customCatalog).forEach((entry) => {
    const brandKey = entry.marca.toLocaleLowerCase();
    const target = byKey.get(brandKey) || { marca: entry.marca, origin: "custom", modelos: [] };
    entry.modelos.forEach((nome) => {
      const index = target.modelos.findIndex((model) => model.nome.toLocaleLowerCase() === nome.toLocaleLowerCase());
      if (index >= 0) target.modelos[index] = { nome, origin: "custom" };
      else target.modelos.push({ nome, origin: "custom" });
    });
    byKey.set(brandKey, target);
  });
  return [...byKey.values()].sort((a, b) => a.marca.localeCompare(b.marca, "pt-BR"));
}

export function validateVehicleEntry(marca, modelo) {
  const brand = String(marca || "").trim();
  const model = String(modelo || "").trim();
  if (!brand) return "Informe uma marca.";
  if (!model) return "Informe um modelo.";
  return "";
}

export function addVehicleModel(catalog, marca, modelo) {
  const error = validateVehicleEntry(marca, modelo);
  if (error) throw new Error(error);
  const next = normalizeVehicleCatalog(catalog);
  const brand = String(marca).trim();
  const model = String(modelo).trim();
  const existing = next.find((entry) => entry.marca.toLocaleLowerCase() === brand.toLocaleLowerCase());
  if (existing) {
    if (!existing.modelos.some((item) => item.toLocaleLowerCase() === model.toLocaleLowerCase())) {
      existing.modelos.push(model);
    }
    return next;
  }
  next.push({ marca: brand, modelos: [model] });
  return next;
}

export function removeVehicleModel(catalog, marca, modelo) {
  return normalizeVehicleCatalog(catalog)
    .map((entry) => entry.marca.toLocaleLowerCase() === String(marca).toLocaleLowerCase()
      ? { ...entry, modelos: entry.modelos.filter((item) => item.toLocaleLowerCase() !== String(modelo).toLocaleLowerCase()) }
      : entry)
    .filter((entry) => entry.modelos.length);
}

export function removeVehicleBrand(catalog, marca) {
  return normalizeVehicleCatalog(catalog)
    .filter((entry) => entry.marca.toLocaleLowerCase() !== String(marca).toLocaleLowerCase());
}

export function renameVehicleBrand(catalog, marca, novoNome) {
  const name = String(novoNome || "").trim();
  if (!name) throw new Error("Informe uma marca.");
  const current = normalizeVehicleCatalog(catalog);
  const target = current.find((entry) => entry.marca.toLocaleLowerCase() === String(marca).toLocaleLowerCase());
  if (!target) return current;
  if (current.some((entry) => entry !== target && entry.marca.toLocaleLowerCase() === name.toLocaleLowerCase())) {
    throw new Error("Essa marca já está cadastrada.");
  }
  target.marca = name;
  return current;
}

export function renameVehicleModel(catalog, marca, modelo, novoModelo) {
  const name = String(novoModelo || "").trim();
  if (!name) throw new Error("Informe um modelo.");
  const current = normalizeVehicleCatalog(catalog);
  const target = current.find((entry) => entry.marca.toLocaleLowerCase() === String(marca).toLocaleLowerCase());
  if (!target) return current;
  if (target.modelos.some((item) => item.toLocaleLowerCase() === name.toLocaleLowerCase() &&
    item.toLocaleLowerCase() !== String(modelo).toLocaleLowerCase())) {
    throw new Error("Esse modelo já está cadastrado para a marca.");
  }
  target.modelos = target.modelos.map((item) =>
    item.toLocaleLowerCase() === String(modelo).toLocaleLowerCase() ? name : item);
  return current;
}

function modelYearKey(marca, modelo) {
  return `${String(marca ?? "").trim().toLocaleLowerCase()}|${String(modelo ?? "").trim().toLocaleLowerCase()}`;
}

export function pickModelYear(marca, modelo, pick) {
  const range = DEFAULT_MODEL_YEARS[modelYearKey(marca, modelo)];
  if (!Array.isArray(range) || range.length < 2) return undefined;
  const [first, last] = range;
  if (!Number.isInteger(first) || !Number.isInteger(last) || last < first) return undefined;
  const years = [];
  for (let year = first; year <= last; year += 1) years.push(year);
  return years.length ? pick(years) : undefined;
}

// Catálogo usado na geração: o padrão da extensão mais o do usuário, juntos por marca
// (sem diferenciar maiúsculas, a mesma chave de normalizeVehicleCatalog). Marcas e modelos
// padrão mantêm a grafia e a ordem padrão; marcas novas entram no fim, na ordem salva.
// A ordem é estável para que withSeed continue determinístico para o mesmo catálogo.
export function mergeVehicleCatalogs(customCatalog) {
  const brands = normalizeVehicleCatalog(DEFAULT_VEHICLE_CATALOG)
    .map((entry) => ({ marca: entry.marca, modelos: [...entry.modelos] }));
  normalizeVehicleCatalog(customCatalog).forEach((entry) => {
    const brandKey = entry.marca.toLocaleLowerCase();
    let target = brands.find((item) => item.marca.toLocaleLowerCase() === brandKey);
    if (!target) {
      target = { marca: entry.marca, modelos: [] };
      brands.push(target);
    }
    entry.modelos.forEach((modelo) => {
      const modelKey = modelo.toLocaleLowerCase();
      if (!target.modelos.some((item) => item.toLocaleLowerCase() === modelKey)) target.modelos.push(modelo);
    });
  });
  return brands.filter((entry) => entry.modelos.length);
}

export function pickVehicle(catalog, pick) {
  const brands = mergeVehicleCatalogs(catalog);
  const brand = pick(brands);
  const modelo = pick(brand.modelos);
  return { marca: brand.marca, modelo, ano: pickModelYear(brand.marca, modelo, pick) };
}
