// Histórico de gerações recentes para restaurar o mesmo lote sem sortear de novo.
export const DEFAULT_HISTORY_LIMIT = 10;

function identificar(entry, now) {
  return entry.id || `geracao-${now}-${Math.random().toString(36).slice(2, 8)}`;
}

export function pushHistory(history, entry, { limit = DEFAULT_HISTORY_LIMIT, now = Date.now() } = {}) {
  const lista = Array.isArray(history) ? history : [];
  if (!entry || !Array.isArray(entry.records) || entry.records.length === 0) return lista.slice();
  const item = {
    id: identificar(entry, now),
    createdAt: entry.createdAt || new Date(now).toISOString(),
    type: entry.type || "person",
    label: entry.label || "Pessoa gerada",
    records: entry.records.map((record) => ({ ...record }))
  };
  return [item, ...lista].slice(0, Math.max(1, limit));
}

// Devolve uma nova lista sem a geração pedida (não altera a original).
export function removeHistoryEntry(history, id) {
  return (Array.isArray(history) ? history : []).filter((entry) => entry.id !== id);
}

export function getHistoryEntry(history, id) {
  return (Array.isArray(history) ? history : []).find((entry) => entry.id === id) || null;
}

export function formatHistoryLabel(entry) {
  if (!entry) return "";
  const hora = new Date(entry.createdAt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  const quantidade = entry.records.length;
  return `${hora} · ${entry.label} (${quantidade} registro${quantidade === 1 ? "" : "s"})`;
}
