// Usuário e senha embutidos na URL (https://usuario:senha@site) de mapeamentos salvos antes de
// normalizePageUrl removê-los. O id do mapeamento manual começa pela URL da página, então leva
// as credenciais junto. Usado na migração do storage, na importação e nas exportações.

// Do "//" até o último "@" antes do caminho, da query ou da âncora.
const URL_USERINFO = /^([a-z][a-z0-9+.-]*:\/\/)[^/\\?#]*@/i;

/** Tira usuário e senha de uma URL (ou de um texto que começa por ela); o resto não muda. */
export function stripUrlCredentials(text) {
  if (typeof text !== "string") return text;
  const stripped = text.replace(URL_USERINFO, "$1");
  try {
    // Formas que o navegador aceita sem as duas barras ("https:usuario:senha@site").
    const parsed = new URL(stripped);
    if (!parsed.username && !parsed.password) return stripped;
    parsed.username = "";
    parsed.password = "";
    return parsed.toString();
  } catch {
    return stripped;
  }
}

/** O id, com sufixo numérico se já estiver em `taken`; o resultado entra em `taken`. */
export function takeUniqueId(id, taken) {
  let unique = id;
  for (let suffix = 2; taken.has(unique); suffix += 1) unique = `${id}-${suffix}`;
  taken.add(unique);
  return unique;
}

/**
 * Mapeamentos com a URL e o id sem credenciais, na mesma ordem e quantidade. Quem já estava
 * limpo volta como a mesma referência; um id limpo que repetiria outro ganha sufixo.
 */
export function sanitizeProfiles(profiles) {
  const clean = profiles.map((profile) => {
    if (!profile || typeof profile !== "object") return null;
    const changes = { id: stripUrlCredentials(profile.id), pageUrl: stripUrlCredentials(profile.pageUrl) };
    return changes.id === profile.id && changes.pageUrl === profile.pageUrl ? null : changes;
  });
  const idChanges = (index) => clean[index] && clean[index].id !== profiles[index].id;
  const taken = new Set(profiles.filter((profile, index) => profile && !idChanges(index)).map((profile) => profile.id));
  return profiles.map((profile, index) => {
    if (!clean[index]) return profile;
    const id = idChanges(index) ? takeUniqueId(clean[index].id, taken) : profile.id;
    // Só os atributos que existiam: um mapeamento sem pageUrl continua sem.
    return { ...profile, ...("id" in profile ? { id } : {}), ...("pageUrl" in profile ? { pageUrl: clean[index].pageUrl } : {}) };
  });
}
