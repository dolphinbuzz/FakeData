import { addVehicleModel, buildVehicleCatalogView, normalizeVehicleCatalog, removeVehicleBrand, removeVehicleModel, renameVehicleBrand } from "../data/vehicle-catalog.js";
import { escapeHtml } from "../domain/html-utils.js";
import { qaSelectorAttr } from "../domain/qa-selector.js";

export function initVehicleCatalogPanel({ state, refs, generate, openRenameBrandModal }) {
  const {
    brandInput,
    modelInput,
    addButton,
    list,
    status,
    openButton,
    modal,
    closeButton
  } = refs;

  function saveVehicleCatalog() {
    chrome.storage.local.set({ "fakedata-vehicle-catalog": state.vehicleCatalog }, () => {
      if (chrome.runtime.lastError) {
        status.textContent = "Não foi possível salvar o catálogo.";
        return;
      }
      renderVehicleCatalog();
      generate();
    });
  }

  function renderModel(entry, model) {
    const name = escapeHtml(model.nome);
    const brand = escapeHtml(entry.marca);
    // Modelos padrão são só leitura; os do usuário mantêm editar e excluir.
    if (model.origin !== "custom") return `<span class="vehicle-model">${name}</span>`;
    return `<span class="vehicle-model is-custom" title="Modelo personalizado">
            ${name} <button type="button"${qaSelectorAttr("vehicle-catalog-model-edit", entry.marca, model.nome)} aria-label="Editar ${name}" data-edit-model="${brand}" data-model="${name}">✎</button>
            <button type="button"${qaSelectorAttr("vehicle-catalog-model-remove", entry.marca, model.nome)} aria-label="Excluir ${name}" data-remove-model="${brand}" data-model="${name}">×</button>
          </span>`;
  }

  function renderBrand(entry, isOpen) {
    const brand = escapeHtml(entry.marca);
    const isCustom = entry.origin === "custom";
    const count = entry.modelos.length;
    const actions = isCustom
      ? `<div class="vehicle-brand-actions">
            <button type="button" class="copy-all-button"${qaSelectorAttr("vehicle-catalog-brand-edit", entry.marca)} data-edit-brand="${brand}">Editar marca</button>
            <button type="button" class="copy-all-button danger-button"${qaSelectorAttr("vehicle-catalog-brand-remove", entry.marca)} data-remove-brand="${brand}">Excluir marca</button>
          </div>`
      : "";
    return `<details class="vehicle-brand-row" qa-selector="vehicle-catalog-item-brand" data-brand-key="${escapeHtml(entry.marca.toLocaleLowerCase())}"${isOpen ? " open" : ""}>
          <summary${qaSelectorAttr("vehicle-catalog-brand-summary", entry.marca)}>
            <span class="vehicle-brand-name">${brand}</span>
            <span class="vehicle-origin-badge${isCustom ? " is-custom" : ""}">${isCustom ? "Personalizada" : "Padrão"}</span>
            <span class="vehicle-model-count">${count} ${count === 1 ? "modelo" : "modelos"}</span>
          </summary>
          ${actions}
          <div class="vehicle-models">${entry.modelos.map((model) => renderModel(entry, model)).join("")}</div>
        </details>`;
  }

  function renderVehicleCatalog() {
    if (!list) return;
    // Preserva as marcas abertas entre uma renderização e outra (ex.: ao excluir um modelo).
    const openKeys = new Set([...list.querySelectorAll("details[open]")].map((item) => item.dataset.brandKey));
    list.innerHTML = buildVehicleCatalogView(state.vehicleCatalog)
      .map((entry) => renderBrand(entry, openKeys.has(entry.marca.toLocaleLowerCase())))
      .join("");
    list.querySelectorAll("[data-remove-brand]").forEach((button) => {
      button.addEventListener("click", () => {
        state.vehicleCatalog = removeVehicleBrand(state.vehicleCatalog, button.dataset.removeBrand);
        saveVehicleCatalog();
      });
    });
    list.querySelectorAll("[data-edit-brand]").forEach((button) => {
      button.addEventListener("click", async () => {
        const newName = await openRenameBrandModal(button.dataset.editBrand);
        if (!newName) return;
        try {
          state.vehicleCatalog = renameVehicleBrand(state.vehicleCatalog, button.dataset.editBrand, newName);
          saveVehicleCatalog();
        } catch (error) {
          status.textContent = error.message;
        }
      });
    });
    list.querySelectorAll("[data-edit-model]").forEach((button) => {
      button.addEventListener("click", () => {
        brandInput.value = button.dataset.editModel;
        modelInput.value = button.dataset.model;
        state.vehicleCatalog = removeVehicleModel(state.vehicleCatalog, button.dataset.editModel, button.dataset.model);
        saveVehicleCatalog();
        modelInput.focus();
      });
    });
    list.querySelectorAll("[data-remove-model]").forEach((button) => {
      button.addEventListener("click", () => {
        state.vehicleCatalog = removeVehicleModel(state.vehicleCatalog, button.dataset.removeModel, button.dataset.model);
        saveVehicleCatalog();
      });
    });
  }

  function addVehicle() {
    try {
      state.vehicleCatalog = addVehicleModel(state.vehicleCatalog, brandInput.value, modelInput.value);
      brandInput.value = "";
      modelInput.value = "";
      status.textContent = "Veículo cadastrado.";
      saveVehicleCatalog();
    } catch (error) {
      status.textContent = error.message;
    }
  }

  function load() {
    chrome.storage.local.get({ "fakedata-vehicle-catalog": [] }, (result) => {
      state.vehicleCatalog = normalizeVehicleCatalog(result["fakedata-vehicle-catalog"]);
      renderVehicleCatalog();
      generate();
    });
  }

  function close() {
    if (modal) modal.hidden = true;
  }

  function open() {
    if (!modal) return;
    modal.hidden = false;
    brandInput.focus();
  }

  if (addButton) addButton.addEventListener("click", addVehicle);
  if (openButton) openButton.addEventListener("click", open);
  if (closeButton) closeButton.addEventListener("click", close);
  if (modal) {
    modal.querySelector("[data-vehicle-modal-close]").addEventListener("click", close);
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && !modal.hidden) close();
    });
  }

  return { load, render: renderVehicleCatalog, open, close };
}
