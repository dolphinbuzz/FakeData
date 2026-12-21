export function getMappingAudit(fields) {
  const locators = new Set();
  return fields.map((field) => {
    const duplicateLocator = field.locatorName && locators.has(field.locatorName);
    if (field.locatorName) locators.add(field.locatorName);
    return {
      elemento: field.label,
      seletorGerado: field.selector,
      locator: field.locatorName || "",
      regraAplicada: field.selectorRule || "desconhecida",
      status: field.selectorStatus === "stable" && !duplicateLocator ? "estável" : "frágil — requer atenção manual",
      sugestao: duplicateLocator ? "Renomear o locator para eliminar a colisão." : (field.selectorSuggestion || "")
    };
  });
}

// Campos que entram no JSON para automação: só os que têm seletor e locator.
export function automationFields(fields) {
  return (fields || []).filter((field) => field.selector && field.locatorName);
}

// Objeto { locatorName: seletor }, na ordem dos campos. Base do "Copiar JSON" e de
// cada arquivo do "Exportar todos os seletores".
export function automationSelectors(fields) {
  return Object.fromEntries(automationFields(fields).map((field) => [field.locatorName, field.selector]));
}

export function auditJson(fields) {
  return JSON.stringify(automationSelectors(fields), null, 2);
}
