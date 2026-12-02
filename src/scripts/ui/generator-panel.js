import { createGeneratorData, generateMappedValue as generateMappedValuePure, parseAgeRange, pick } from "../generators.js";
import { DDDS, ESTADOS } from "../data/estados.js";
import { escapeHtml } from "../domain/html-utils.js";
import { parseBatchSize, serializeRecordsAsCsv, serializeRecordsAsJson, serializeRecordsAsSql, serializeRecordsAsXml } from "../domain/batch-export.js";
import { formatHistoryLabel, getHistoryEntry, pushHistory } from "../domain/generation-history.js";
import { withSeed } from "../domain/random-source.js";
import { resolveFieldValue } from "../domain/field-value.js";
import { resolveVehicleContext } from "../domain/vehicle-context.js";

export function initGeneratorPanel({ state, refs, copyText }) {
  const {
    resultSection,
    resultFields,
    resultTitle,
    generateLabel,
    generateButton,
    copyJsonButton,
    batchSizeInput,
    batchStatus,
    exportJsonButton,
    exportCsvButton,
    exportSqlButton,
    exportXmlButton,
    generationHistory,
    restoreHistoryButton,
    personOptions,
    companyOptions,
    vehicleOptions,
    openVehicleCatalogButton,
    ufSelect,
    cpfFormatted,
    cnpjFormatted,
    cnpjAlphanumeric,
    renavamFormatted,
    ageRange,
    genderSelect,
    cityInput,
    customMask,
    seedValue,
    pixType,
    passwordLength,
    passwordUpper,
    passwordLower,
    passwordDigits,
    passwordSymbols,
    typeButtons
  } = refs;

  const generatorConfig = {
    getState: () => gerarEstadoSelecionado(),
    ddds: DDDS,
    getCpfFormatted: () => cpfFormatted ? cpfFormatted.checked : true,
    getCnpjFormatted: () => cnpjFormatted ? cnpjFormatted.checked : true,
    getCnpjAlphanumeric: () => cnpjAlphanumeric ? cnpjAlphanumeric.checked : false,
    getRenavamFormatted: () => renavamFormatted ? renavamFormatted.checked : false,
    getVehicleCatalog: () => state.vehicleCatalog,
    getGender: () => (genderSelect ? genderSelect.value : ""),
    getCity: () => (cityInput ? cityInput.value : ""),
    getCustomMask: () => (customMask && customMask.value ? customMask.value : "###.###.###-##"),
    getAgeRange: () => parseAgeRange(ageRange ? ageRange.value : "all"),
    getPixType: () => pixType ? pixType.value : "aleatoria",
    getPasswordRules: () => ({
      length: passwordLength ? Number(passwordLength.value) : 12,
      upper: passwordUpper ? passwordUpper.checked : true,
      lower: passwordLower ? passwordLower.checked : true,
      digits: passwordDigits ? passwordDigits.checked : true,
      symbols: passwordSymbols ? passwordSymbols.checked : true
    })
  };
  const data = createGeneratorData(generatorConfig);
  let currentBatch = [];
  let history = [];

  ESTADOS.forEach((estado) => {
    const option = document.createElement("option");
    option.value = estado.sigla;
    option.textContent = `${estado.sigla} - ${estado.nome}`;
    ufSelect.appendChild(option);
  });
  ufSelect.value = localStorage.getItem("fakedata-uf") || "ALL";

  typeButtons.forEach((button) => {
    button.addEventListener("click", () => {
      state.selectedType = button.dataset.type;
      typeButtons.forEach((item) => item.classList.remove("active"));
      button.classList.add("active");
      generateLabel.textContent = data[state.selectedType].label;
      personOptions.classList.toggle("is-hidden", state.selectedType !== "person");
      companyOptions.classList.toggle("is-hidden", state.selectedType !== "company");
      vehicleOptions.classList.toggle("is-hidden", state.selectedType !== "vehicle");
      if (openVehicleCatalogButton) openVehicleCatalogButton.hidden = state.selectedType !== "vehicle";
      generate();
    });
  });

  generateButton.addEventListener("click", generate);
  ufSelect.addEventListener("change", () => {
    generate();
    localStorage.setItem("fakedata-uf", ufSelect.value);
  });
  copyJsonButton.addEventListener("click", () => copyText(
    currentBatch.length > 1 ? serializeRecordsAsJson(currentBatch) : JSON.stringify(state.currentResult, null, 2),
    copyJsonButton
  ));
  if (exportJsonButton) exportJsonButton.addEventListener("click", () => downloadBatch("json"));
  if (exportCsvButton) exportCsvButton.addEventListener("click", () => downloadBatch("csv"));
  if (exportSqlButton) exportSqlButton.addEventListener("click", () => downloadBatch("sql"));
  if (exportXmlButton) exportXmlButton.addEventListener("click", () => downloadBatch("xml"));
  if (restoreHistoryButton) restoreHistoryButton.addEventListener("click", restoreHistory);
  renderHistory();

  function renderHistory() {
    if (!generationHistory) return;
    generationHistory.innerHTML = [
      `<option value="">Histórico${history.length ? ` (${history.length})` : ""}</option>`,
      ...history.map((entry) =>
        `<option value="${escapeHtml(entry.id)}">${escapeHtml(formatHistoryLabel(entry))}</option>`)
    ].join("");
  }

  function restoreHistory() {
    const entry = getHistoryEntry(history, generationHistory ? generationHistory.value : "");
    if (!entry) {
      if (batchStatus) batchStatus.textContent = "Selecione uma geração do histórico.";
      return;
    }
    currentBatch = entry.records.map((record) => ({ ...record }));
    setBatchActionsEnabled(true);
    state.currentResult = currentBatch[0];
    resultTitle.textContent = currentBatch.length > 1
      ? `${entry.label}: ${currentBatch.length} registros`
      : entry.label;
    if (batchStatus) {
      batchStatus.textContent = currentBatch.length > 1
        ? `${currentBatch.length} registros restaurados do histórico.`
        : "Registro restaurado do histórico.";
    }
    renderResultFields(Object.keys(currentBatch[0]));
    resultSection.classList.remove("is-hidden");
  }

  function renderResultFields(labels) {
    resultFields.innerHTML = labels.map((label) => `
      <div class="result-field">
        <span class="field-label">${escapeHtml(label)}</span>
        <span class="field-value" title="${escapeHtml(state.currentResult[label])}">${escapeHtml(state.currentResult[label])}</span>
        <button class="copy-field-button" type="button" aria-label="Copiar ${escapeHtml(label)}" data-value="${escapeHtml(state.currentResult[label])}">⧉</button>
      </div>
    `).join("");
    resultFields.querySelectorAll(".copy-field-button").forEach((button) => {
      button.addEventListener("click", () => copyText(button.dataset.value, button));
    });
  }

  function gerarEstadoSelecionado() {
    const selectedUf = ufSelect.value;
    if (selectedUf === "ALL") return pick(ESTADOS);
    return ESTADOS.find((estado) => estado.sigla === selectedUf) || pick(ESTADOS);
  }

  function generate() {
    const definition = data[state.selectedType];
    let count;
    try {
      count = parseBatchSize(batchSizeInput ? batchSizeInput.value : 1);
    } catch (error) {
      currentBatch = [];
      setBatchActionsEnabled(false);
      if (batchStatus) batchStatus.textContent = error.message;
      return;
    }
    const seed = seedValue ? seedValue.value : "";
    currentBatch = withSeed(seed, () => Array.from({ length: count }, () => {
      const context = definition.context ? definition.context() : {};
      return Object.fromEntries(definition.fields.map(([label, create]) => [label, create(context)]));
    }));
    setBatchActionsEnabled(true);
    state.currentResult = currentBatch[0];

    history = pushHistory(history, {
      type: state.selectedType,
      label: definition.title,
      records: currentBatch
    });
    renderHistory();

    resultTitle.textContent = count > 1 ? `${definition.label}: ${count} registros` : definition.title;
    if (batchStatus) batchStatus.textContent = count === 1
      ? "1 registro gerado."
      : `${count} registros gerados.`;
    renderResultFields(definition.fields.map(([label]) => label));
    resultSection.classList.remove("is-hidden");
  }

  function setBatchActionsEnabled(enabled) {
    [copyJsonButton, exportJsonButton, exportCsvButton, exportSqlButton, exportXmlButton].forEach((button) => {
      if (button) button.disabled = !enabled;
    });
  }

  function downloadBatch(format) {
    if (!currentBatch.length) {
      if (batchStatus) batchStatus.textContent = "Gere registros válidos antes de exportar.";
      return;
    }
    const config = {
      json: { extension: "json", mimeType: "application/json;charset=utf-8", serialize: serializeRecordsAsJson },
      csv: { extension: "csv", mimeType: "text/csv;charset=utf-8", serialize: serializeRecordsAsCsv },
      sql: { extension: "sql", mimeType: "application/sql;charset=utf-8", serialize: (records) => serializeRecordsAsSql(records) },
      xml: { extension: "xml", mimeType: "application/xml;charset=utf-8", serialize: serializeRecordsAsXml }
    }[format] || {
      extension: "json", mimeType: "application/json;charset=utf-8", serialize: serializeRecordsAsJson
    };
    try {
      const content = config.serialize(currentBatch);
      const url = URL.createObjectURL(new Blob([content], { type: config.mimeType }));
      const link = document.createElement("a");
      link.href = url;
      link.download = `fakedata-${state.selectedType}-${currentBatch.length}.${config.extension}`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 0);
    } catch (error) {
      console.error("Não foi possível exportar os registros.", error);
      if (batchStatus) batchStatus.textContent = "Não foi possível exportar os registros.";
    }
  }

  function generateFieldValue(field) {
    return resolveFieldValue(field, (type, inputType) => {
      const vehicleContext = resolveVehicleContext(state.vehicleCatalog, state.pageFields, pick, type);
      return generateMappedValuePure(type, data.person.context(), inputType, { ...generatorConfig, vehicleContext });
    });
  }

  // Only pinned fields constrain vehicle brand/model selection for bulk fills.
  function generateAllFieldValues(fields) {
    const context = data.person.context();
    const pinnedFields = fields.map((field) => (field.fixed ? field : { ...field, value: "" }));
    const vehicleContext = resolveVehicleContext(state.vehicleCatalog, pinnedFields, pick);
    return fields.map((field) => resolveFieldValue(field, (type, inputType) =>
      generateMappedValuePure(type, context, inputType, { ...generatorConfig, vehicleContext })));
  }

  return { generate, generateFieldValue, generateAllFieldValues };
}
