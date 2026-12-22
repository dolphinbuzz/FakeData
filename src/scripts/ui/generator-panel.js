import { buildMappedRecord, createGeneratorData, generateMappedValue as generateMappedValuePure, parseAgeRange, pick, pickMappedValue } from "../generators.js";
import { DDDS, ESTADOS } from "../data/estados.js";
import { escapeHtml } from "../domain/html-utils.js";
import { qaSelectorAttr } from "../domain/qa-selector.js";
import { parseBatchSize, serializeRecordsAsCsv, serializeRecordsAsJson, serializeRecordsAsSql, serializeRecordsAsXml } from "../domain/batch-export.js";
import { formatHistoryLabel, getHistoryEntry, pushHistory, removeHistoryEntry } from "../domain/generation-history.js";
import { normalizeSeed, random, withSeed } from "../domain/random-source.js";
import { resolveFieldFills, resolveFieldType, resolveFieldValue } from "../domain/field-value.js";
import { findConfirmationSource } from "../domain/confirmation-fields.js";
import { resolveVehicleContext } from "../domain/vehicle-context.js";
import { fetchAddressByCep, fetchMunicipiosByUf } from "../domain/address-api.js";
import { pickRealAddress } from "../domain/real-address.js";
import { realAddressService } from "../domain/real-address-service.js";
import { downloadFile } from "./download.js";
import { displayResultLabel, groupResultLabels } from "../domain/result-groups.js";
import { isSearchActive, matchesResultSearch } from "../domain/result-search.js";

// Tipos de mapeamento que vêm do endereço da geração.
const ADDRESS_FIELD_TYPES = new Set(["cep", "address", "neighborhood", "city", "state", "latitude", "longitude"]);

export function initGeneratorPanel({ state, refs, copyText }) {
  const {
    resultSection,
    resultFields,
    resultTitle,
    resultSearchInput,
    resultSearchEmpty,
    generateLabel,
    generateButton,
    copyJsonButton,
    batchSizeInput,
    batchStatus,
    exportJsonButton,
    exportCsvButton,
    exportSqlButton,
    exportXmlButton,
    downloadMenuButton,
    generationHistory,
    restoreHistoryButton,
    deleteHistoryButton,
    personOptions,
    companyOptions,
    openVehicleCatalogButton,
    ufSelect,
    cpfFormatted,
    cnpjFormatted,
    cnpjAlphanumeric,
    ageRange,
    genderSelect,
    cityInput,
    cityDatalist,
    cepInput,
    lookupCepButton,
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

  let addressOverride = null;
  let municipalityRequestId = 0;
  // Endereços já resolvidos (BrasilAPI ou lista) para a geração em andamento. Os registros
  // usam um por vez, em rodízio: num lote, no máximo BATCH_DISTINCT_CEP_LIMIT CEPs distintos.
  let addressPool = null;
  let addressPoolIndex = 0;
  let generationRequestId = 0;
  const generatorConfig = {
    getState: () => gerarEstadoSelecionado(),
    ddds: DDDS,
    getCpfFormatted: () => cpfFormatted ? cpfFormatted.checked : true,
    getCnpjFormatted: () => cnpjFormatted ? cnpjFormatted.checked : true,
    getCnpjAlphanumeric: () => cnpjAlphanumeric ? cnpjAlphanumeric.checked : false,
    getVehicleCatalog: () => state.vehicleCatalog,
    getGender: () => (genderSelect ? genderSelect.value : ""),
    getCity: () => (cityInput ? cityInput.value : ""),
    getCustomMask: () => (customMask && customMask.value ? customMask.value : "###.###.###-##"),
    getAgeRange: () => parseAgeRange(ageRange ? ageRange.value : "all"),
    getPixType: () => pixType ? pixType.value : "aleatoria",
    getAddressOverride: () => addressOverride,
    getRealAddress: (estado, cidade) => nextPoolAddress()
      || pickRealAddress({ uf: estado && estado.sigla, city: cidade, cities: estado && estado.cidades }),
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
  // Geração que está na tela agora (para saber se a exclusão precisa limpar o resultado).
  let displayedEntryId = null;

  ESTADOS.forEach((estado) => {
    const option = document.createElement("option");
    option.value = estado.sigla;
    option.textContent = `${estado.sigla} - ${estado.nome}`;
    ufSelect.appendChild(option);
  });
  ufSelect.value = localStorage.getItem("fakedata-uf") || "ALL";
  loadMunicipios();

  typeButtons.forEach((button) => {
    button.addEventListener("click", () => {
      state.selectedType = button.dataset.type;
      typeButtons.forEach((item) => item.classList.remove("active"));
      button.classList.add("active");
      generateLabel.textContent = data[state.selectedType].label;
      personOptions.classList.toggle("is-hidden", state.selectedType !== "person");
      companyOptions.classList.toggle("is-hidden", state.selectedType !== "company");
      if (openVehicleCatalogButton) openVehicleCatalogButton.hidden = state.selectedType !== "vehicle";
      generate();
    });
  });

  // Só o clique em Gerar consulta a BrasilAPI; as gerações automáticas (abertura, troca de
  // tipo ou UF) usam a lista local, para não gastar chamadas com prévias.
  generateButton.addEventListener("click", () => generate({ recordHistory: true, useNetwork: true }));
  ufSelect.addEventListener("change", () => {
    addressOverride = null;
    loadMunicipios();
    generate();
    localStorage.setItem("fakedata-uf", ufSelect.value);
  });
  if (cityInput) cityInput.addEventListener("change", () => {
    addressOverride = null;
  });
  if (cepInput) cepInput.addEventListener("change", () => {
    addressOverride = null;
  });
  if (lookupCepButton) lookupCepButton.addEventListener("click", lookupCep);
  copyJsonButton.addEventListener("click", () => copyText(
    currentBatch.length > 1 ? serializeRecordsAsJson(currentBatch) : JSON.stringify(state.currentResult, null, 2),
    copyJsonButton
  ));
  if (exportJsonButton) exportJsonButton.addEventListener("click", () => downloadBatch("json"));
  if (exportCsvButton) exportCsvButton.addEventListener("click", () => downloadBatch("csv"));
  if (exportSqlButton) exportSqlButton.addEventListener("click", () => downloadBatch("sql"));
  if (exportXmlButton) exportXmlButton.addEventListener("click", () => downloadBatch("xml"));
  if (restoreHistoryButton) restoreHistoryButton.addEventListener("click", restoreHistory);
  if (deleteHistoryButton) deleteHistoryButton.addEventListener("click", deleteHistoryEntry);
  if (resultSearchInput) {
    // "search" cobre o X nativo e o Esc do campo type="search".
    resultSearchInput.addEventListener("input", applyResultSearch);
    resultSearchInput.addEventListener("search", applyResultSearch);
  }
  renderHistory();

  function renderHistory() {
    if (!generationHistory) return;
    generationHistory.innerHTML = [
      `<option value="" qa-selector="history-option-placeholder">Histórico${history.length ? ` (${history.length})` : ""}</option>`,
      ...history.map((entry) =>
        `<option value="${escapeHtml(entry.id)}" qa-selector="history-option-entry">${escapeHtml(formatHistoryLabel(entry))}</option>`)
    ].join("");
  }

  // Tira a geração selecionada do histórico; o resultado exibido na tela continua como está.
  function deleteHistoryEntry() {
    const entry = getHistoryEntry(history, generationHistory ? generationHistory.value : "");
    if (!entry) {
      if (batchStatus) batchStatus.textContent = "Selecione uma geração do histórico para excluir.";
      return;
    }
    history = removeHistoryEntry(history, entry.id);
    renderHistory();
    if (entry.id !== displayedEntryId) {
      if (batchStatus) batchStatus.textContent = "Geração excluída do histórico.";
      return;
    }
    // Era a geração exibida: os dados saem da tela também, senão parece que nada foi excluído.
    displayedEntryId = null;
    currentBatch = [];
    state.currentResult = null;
    setBatchActionsEnabled(false);
    resultTitle.textContent = "Nenhum resultado na tela";
    resultFields.innerHTML = "";
    applyResultSearch();
    if (batchStatus) batchStatus.textContent = "Geração excluída do histórico. Gere novos dados ou restaure outra geração.";
  }

  function restoreHistory() {
    const entry = getHistoryEntry(history, generationHistory ? generationHistory.value : "");
    if (!entry) {
      if (batchStatus) batchStatus.textContent = "Selecione uma geração do histórico.";
      return;
    }
    currentBatch = entry.records.map((record) => ({ ...record }));
    displayedEntryId = entry.id;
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
    renderResultFields(Object.keys(currentBatch[0]), entry.type);
    resultSection.classList.remove("is-hidden");
  }

  function resultFieldMarkup(label) {
    const value = escapeHtml(state.currentResult[label]);
    const shownLabel = escapeHtml(displayResultLabel(label));
    return `
      <div class="result-field" qa-selector="result-field-row">
        <span class="field-label"${qaSelectorAttr("result-field-label", label)}>${shownLabel}</span>
        <span class="field-value"${qaSelectorAttr("result-field-value", label)} title="${value}">${value}</span>
        <button class="copy-field-button"${qaSelectorAttr("result-field-copy", label)} type="button" aria-label="Copiar ${shownLabel}" data-value="${value}"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2"></rect><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"></path></svg></button>
      </div>`;
  }

  // Todos os grupos começam fechados, para o usuário ver de relance o que há e abrir só o
  // que quiser. Os que ele abrir continuam abertos nas próximas gerações e trocas de tipo.
  const openResultGroups = new Set();

  function renderResultFields(labels, type) {
    const groups = groupResultLabels(type, labels);
    resultFields.innerHTML = groups.map((group) => {
      const rows = group.labels.map(resultFieldMarkup).join("");
      if (!group.title) return rows;
      return `
        <details class="result-group" qa-selector="result-group-section" data-group="${escapeHtml(group.title)}" ${openResultGroups.has(group.title) ? "open" : ""}>
          <summary${qaSelectorAttr("result-group-summary", group.title)}><span>${escapeHtml(group.title)}</span><span class="result-group-count">${group.labels.length} ${group.labels.length === 1 ? "campo" : "campos"}</span></summary>
          <div class="result-group-fields">${rows}</div>
        </details>`;
    }).join("");
    resultFields.querySelectorAll(".result-group").forEach((details) => {
      details.addEventListener("toggle", () => {
        // Com a busca ativa quem abre e fecha as seções é o filtro; guardar isso apagaria a
        // escolha do usuário, que volta quando a busca é limpa.
        if (isSearchActive(currentSearchQuery())) return;
        if (details.open) openResultGroups.add(details.dataset.group);
        else openResultGroups.delete(details.dataset.group);
      });
    });
    resultFields.querySelectorAll(".copy-field-button").forEach((button) => {
      button.addEventListener("click", () => copyText(button.dataset.value, button));
    });
    // O texto da busca continua ao gerar de novo, trocar de tipo ou restaurar do histórico.
    applyResultSearch();
  }

  function currentSearchQuery() {
    return resultSearchInput ? resultSearchInput.value : "";
  }

  // Esconde os campos cujo nome exibido não contém o texto buscado. Em Pessoa, abre as seções
  // com resultado e esconde as vazias; sem busca, as seções voltam ao que o usuário escolheu.
  function applyResultSearch() {
    const query = currentSearchQuery();
    const active = isSearchActive(query);
    // Filtrar encolhe a página; sem isso o navegador puxa a rolagem para cima a cada letra e o
    // campo de busca sai do lugar. A altura do início da busca vale até ela ser limpa.
    if (resultSection) {
      if (!active) resultSection.style.minHeight = "";
      else if (!resultSection.style.minHeight) resultSection.style.minHeight = `${resultSection.offsetHeight}px`;
    }
    const fields = [...resultFields.querySelectorAll(".result-field")];
    let matches = 0;
    fields.forEach((field) => {
      const label = field.querySelector(".field-label");
      const match = matchesResultSearch(label ? label.textContent : "", query);
      field.classList.toggle("is-hidden", !match);
      if (match) matches += 1;
    });
    resultFields.querySelectorAll(".result-group").forEach((details) => {
      const hasMatch = Boolean(details.querySelector(".result-field:not(.is-hidden)"));
      details.classList.toggle("is-hidden", active && !hasMatch);
      details.open = active ? hasMatch : openResultGroups.has(details.dataset.group);
    });
    const nothingFound = active && fields.length > 0 && matches === 0;
    resultFields.classList.toggle("is-hidden", nothingFound);
    if (resultSearchEmpty) {
      // textContent não interpreta HTML: o texto digitado aparece como foi escrito.
      resultSearchEmpty.textContent = nothingFound ? `Nenhum dado encontrado para "${query.trim()}".` : "";
      resultSearchEmpty.hidden = !nothingFound;
    }
  }

  function gerarEstadoSelecionado() {
    const selectedUf = ufSelect.value;
    if (selectedUf === "ALL") return pick(ESTADOS);
    return ESTADOS.find((estado) => estado.sigla === selectedUf) || pick(ESTADOS);
  }

  async function loadMunicipios() {
    if (!cityDatalist) return;
    const requestId = ++municipalityRequestId;
    const uf = ufSelect ? ufSelect.value : "ALL";
    if (uf === "ALL") {
      cityDatalist.innerHTML = ESTADOS
        .flatMap((estado) => estado.cidades)
        .filter((cidade, index, cidades) => cidades.indexOf(cidade) === index)
        .map((cidade) => `<option value="${escapeHtml(cidade)}"></option>`)
        .join("");
      return;
    }

    const localEstado = ESTADOS.find((estado) => estado.sigla === uf);
    cityDatalist.innerHTML = (localEstado ? localEstado.cidades : [])
      .map((cidade) => `<option value="${escapeHtml(cidade)}"></option>`)
      .join("");
    try {
      const municipios = await fetchMunicipiosByUf(uf);
      if (requestId !== municipalityRequestId) return;
      cityDatalist.innerHTML = municipios
        .map((municipio) => `<option value="${escapeHtml(municipio.nome)}"></option>`)
        .join("");
    } catch (_error) {
      if (requestId !== municipalityRequestId) return;
      if (batchStatus) batchStatus.textContent = "Municípios locais usados: API de municípios indisponível.";
    }
  }

  async function lookupCep() {
    if (!cepInput) return;
    if (batchStatus) batchStatus.textContent = "Consultando CEP...";
    try {
      const address = await fetchAddressByCep(cepInput.value);
      addressOverride = address;
      if (ufSelect) ufSelect.value = address.state;
      if (cityInput) cityInput.value = address.city;
      await loadMunicipios();
      if (batchStatus) batchStatus.textContent = "Endereço localizado pela API.";
    } catch (error) {
      addressOverride = null;
      if (batchStatus) {
        batchStatus.textContent = error.code === "CEP_NOT_FOUND"
          ? "CEP não encontrado. Dados locais serão usados."
          : "API de CEP indisponível. Dados locais serão usados.";
      }
    }
  }

  async function prepareAddressForGeneration() {
    if (addressOverride || !cepInput || !String(cepInput.value || "").trim()) return "";
    try {
      addressOverride = await fetchAddressByCep(cepInput.value);
      if (ufSelect) ufSelect.value = addressOverride.state;
      if (cityInput) cityInput.value = addressOverride.city;
      return "";
    } catch (error) {
      addressOverride = null;
      return error.code === "CEP_NOT_FOUND"
        ? "CEP não encontrado; dados locais usados."
        : "API de CEP indisponível; dados locais usados.";
    }
  }

  function nextPoolAddress() {
    if (!addressPool || !addressPool.length) return null;
    const address = addressPool[addressPoolIndex % addressPool.length];
    addressPoolIndex += 1;
    return { ...address };
  }

  function withAddressPool(pool, callback) {
    addressPool = pool && pool.length ? pool : null;
    addressPoolIndex = 0;
    try {
      return callback();
    } finally {
      addressPool = null;
      addressPoolIndex = 0;
    }
  }

  function typedCep() {
    return cepInput ? String(cepInput.value || "").trim() : "";
  }

  // UF e cidade usadas para sortear os CEPs reais. Empresa não tem campo de cidade.
  function realAddressFilter() {
    return {
      uf: ufSelect ? ufSelect.value : "ALL",
      city: state.selectedType === "person" && cityInput ? cityInput.value : ""
    };
  }

  // Com seed a saída precisa ser determinística: nada de rede, só a lista local.
  function canFetchRealAddress() {
    if (seedValue && normalizeSeed(seedValue.value)) return false;
    return realAddressService.canUseNetwork();
  }

  function setGenerating(loading) {
    if (!generateButton) return;
    generateButton.classList.toggle("is-loading", loading);
    if (loading) generateButton.setAttribute("aria-busy", "true");
    else generateButton.removeAttribute("aria-busy");
  }

  // Só o clique em Gerar guarda no histórico. As gerações automáticas (abertura da extensão,
  // troca de tipo, UF ou catálogo) só atualizam a tela, para o histórico ter apenas o que o
  // usuário pediu.
  function generate({ recordHistory = false, useNetwork = false } = {}) {
    const requestId = ++generationRequestId;
    if (state.selectedType === "person" && typedCep() && !addressOverride) {
      return prepareAddressForGeneration().then((addressFallbackMessage) => {
        if (requestId !== generationRequestId) return;
        generateRecords(addressFallbackMessage, recordHistory);
      });
    }
    const usesAddress = state.selectedType === "person" || state.selectedType === "company";
    const hasOverride = state.selectedType === "person" && addressOverride;
    if (!useNetwork || !usesAddress || hasOverride || !canFetchRealAddress()) {
      generateRecords("", recordHistory);
      return undefined;
    }
    let count;
    try {
      count = parseBatchSize(batchSizeInput ? batchSizeInput.value : 1);
    } catch (_error) {
      // generateRecords mostra a mensagem do tamanho de lote inválido.
      generateRecords("", recordHistory);
      return undefined;
    }
    // Estado de carregando sem travar a tela: o botão continua clicável e um clique novo
    // só faz a resposta anterior ser descartada.
    setGenerating(true);
    if (batchStatus) batchStatus.textContent = "Buscando endereço real na BrasilAPI...";
    return realAddressService.resolveAddresses({ ...realAddressFilter(), count })
      .catch(() => [])
      .then((pool) => {
        if (requestId !== generationRequestId) return;
        const usedLocalData = pool.length > 0 && !pool.some((address) => address.source === "api");
        generateRecords(usedLocalData ? "BrasilAPI indisponível; endereços da lista local usados." : "", recordHistory, pool);
      })
      .finally(() => {
        if (requestId === generationRequestId) setGenerating(false);
      });
  }

  function generateRecords(addressFallbackMessage = "", recordHistory = false, pool = null) {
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
    try {
      currentBatch = withAddressPool(pool, () => withSeed(seed, () => Array.from({ length: count }, () => {
        const context = definition.context ? definition.context() : {};
        return Object.fromEntries(definition.fields.map(([label, create]) => [label, create(context)]));
      })));
    } catch (error) {
      // Sem isso uma exceção nos geradores deixava o botão "sem efeito": nada
      // mudava na tela e o erro só aparecia no console.
      currentBatch = [];
      displayedEntryId = null;
      state.currentResult = null;
      setBatchActionsEnabled(false);
      const message = `Não foi possível gerar os dados: ${error && error.message ? error.message : error}`;
      if (batchStatus) batchStatus.textContent = message;
      if (typeof console !== "undefined" && typeof console.error === "function") {
        console.error("[FakeData] Falha ao gerar dados", error);
      }
      if (resultSection) resultSection.classList.remove("is-hidden");
      return;
    }
    setBatchActionsEnabled(true);
    state.currentResult = currentBatch[0];

    if (recordHistory) {
      history = pushHistory(history, {
        type: state.selectedType,
        label: definition.title,
        records: currentBatch
      });
      displayedEntryId = history[0] ? history[0].id : null;
      renderHistory();
    } else {
      displayedEntryId = null;
    }

    resultTitle.textContent = count > 1 ? `${definition.label}: ${count} registros` : definition.title;
    if (batchStatus) {
      const successMessage = count === 1 ? "1 registro gerado." : `${count} registros gerados.`;
      batchStatus.textContent = addressFallbackMessage
        ? `${successMessage} ${addressFallbackMessage}`
        : successMessage;
    }
    renderResultFields(definition.fields.map(([label]) => label), state.selectedType);
    // Sem rolagem automática: a tela fica onde o usuário estava ao escolher o tipo.
    if (resultSection) resultSection.classList.remove("is-hidden");
  }

  function setBatchActionsEnabled(enabled) {
    [copyJsonButton, downloadMenuButton, exportJsonButton, exportCsvButton, exportSqlButton, exportXmlButton].forEach((button) => {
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
      downloadFile(content, `fakedata-${state.selectedType}-${currentBatch.length}.${config.extension}`, config.mimeType);
    } catch (error) {
      console.error("Não foi possível exportar os registros.", error);
      if (batchStatus) batchStatus.textContent = "Não foi possível exportar os registros.";
    }
  }

  // Valor de um campo da página e `optionPick`: número em [0, 1) com que o content script
  // escolhe a opção de um select quando nenhuma corresponde ao valor (o content não sorteia
  // mais com Math.random). Os dois saem do random() do domínio. A seed vale só em Gerar
  // dados: o preenchimento da página sorteia de novo a cada clique, por decisão do usuário.
  // Confirmação ("Confirmar senha") sem "Valor próprio" copia o valor atual da origem no
  // cartão (o último preenchido ou o fixado); sem valor na origem, gera como os demais.
  function generateFieldFill(field) {
    const source = field.fixed || field.ownValue ? null : findConfirmationSource(state.pageFields, field);
    const sourceValue = source ? (source.fixed ? source.fixedValue : source.value) : "";
    if (sourceValue !== "" && sourceValue != null) return { value: sourceValue, optionPick: random() };
    const value = resolveFieldValue(field, (type, inputType) => {
      const vehicleContext = resolveVehicleContext(state.vehicleCatalog, state.pageFields, pick, type);
      return generateMappedValuePure(type, data.person.context(), inputType, { ...generatorConfig, vehicleContext });
    });
    return { value, optionPick: random() };
  }

  // Only pinned fields constrain vehicle brand/model selection for bulk fills.
  // Um único registro por execução (buildMappedRecord): CPF, e-mail, senha, telefone, Pix e
  // endereço se repetem nos campos do mesmo tipo, e as confirmações copiam a origem (veja
  // resolveFieldFills). Com a opção desligada ou "Valor próprio", o campo gera o dele. Com campos de endereço a preencher, consulta a BrasilAPI (uma
  // chamada) e devolve uma Promise; sem eles, devolve os valores na hora.
  // Devolve `{ value, optionPick }` por campo (veja generateFieldFill).
  function generateAllFieldFills(fields) {
    const build = (pool) => withAddressPool(pool, () => {
      const context = data.person.context();
      const pinnedFields = fields.map((field) => (field.fixed ? field : { ...field, value: "" }));
      const vehicleContext = resolveVehicleContext(state.vehicleCatalog, pinnedFields, pick);
      const options = { ...generatorConfig, vehicleContext };
      const record = buildMappedRecord(context, options);
      const values = resolveFieldFills(fields, {
        sameValueByType: state.sameValueByType !== false,
        pickShared: (type, inputType) => pickMappedValue(record, type, inputType),
        generateOwn: (type, inputType) => generateMappedValuePure(type, context, inputType, options)
      });
      return values.map((value) => ({ value, optionPick: random() }));
    });
    const fillsAddress = fields.some((field) => !field.fixed && ADDRESS_FIELD_TYPES.has(resolveFieldType(field)));
    if (!fillsAddress || addressOverride || !canFetchRealAddress()) return build(null);
    const filter = { uf: ufSelect ? ufSelect.value : "ALL", city: cityInput ? cityInput.value : "" };
    return realAddressService.resolveAddresses({ ...filter, count: 1 })
      .catch(() => [])
      .then((pool) => build(pool));
  }

  return { generate, generateFieldFill, generateAllFieldFills };
}
