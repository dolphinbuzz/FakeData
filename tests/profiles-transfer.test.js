import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/scripts/ui/download.js", () => ({ downloadFile: vi.fn() }));

const { downloadFile } = await import("../src/scripts/ui/download.js");
const { createProfilesTransfer } = await import("../src/scripts/ui/profiles-transfer.js");

const BASE_URL = "https://sistema.example.test";

function perfil(id, name, fields = [{ label: "E-mail", selector: "#email", dataType: "email" }]) {
  return { id, name, pageUrl: `${BASE_URL}/cadastro`, fields };
}

function arquivoJson(conteudo, nome = "perfis.json") {
  return new File([typeof conteudo === "string" ? conteudo : JSON.stringify(conteudo)], nome, { type: "application/json" });
}

/**
 * Monta o módulo com dependências falsas e um storage em memória por base URL.
 * `status` resolve na próxima mensagem de status (a importação é assíncrona: FileReader).
 */
function montar({ activeBaseUrl = BASE_URL, salvos = [], comWrite = true } = {}) {
  const storage = { [BASE_URL]: salvos.map((p) => ({ ...p })) };
  const mensagens = [];
  let aguardando = null;
  const deps = {
    state: { activeBaseUrl },
    readProfiles: vi.fn((baseUrl, callback) => callback((storage[baseUrl] || []).map((p) => ({ ...p })))),
    writeProfiles: comWrite
      ? vi.fn((baseUrl, profiles, callback) => {
        storage[baseUrl] = profiles;
        callback();
      })
      : undefined,
    updateSavedProfiles: vi.fn(),
    setStatus: vi.fn((mensagem) => {
      mensagens.push(mensagem);
      if (aguardando) {
        aguardando(mensagem);
        aguardando = null;
      }
    })
  };
  const transfer = createProfilesTransfer(deps);
  const proximoStatus = () => new Promise((resolve) => { aguardando = resolve; });
  return { transfer, deps, storage, mensagens, proximoStatus };
}

beforeEach(() => {
  downloadFile.mockClear();
});

describe("exportação de perfis", () => {
  it("pede para abrir uma página quando não há página ativa", () => {
    const { transfer, deps } = montar({ activeBaseUrl: "" });

    transfer.exportProfilesFile();

    expect(deps.setStatus).toHaveBeenCalledWith("Abra uma página para exportar os mapeamentos salvos.");
    expect(deps.readProfiles).not.toHaveBeenCalled();
    expect(downloadFile).not.toHaveBeenCalled();
  });

  it("avisa e não baixa nada quando não há perfis salvos", () => {
    const { transfer, deps } = montar({ salvos: [] });

    transfer.exportProfilesFile();

    expect(deps.readProfiles).toHaveBeenCalledWith(BASE_URL, expect.any(Function));
    expect(deps.setStatus).toHaveBeenCalledWith("Nenhum mapeamento salvo para exportar.");
    expect(downloadFile).not.toHaveBeenCalled();
  });

  it("baixa um JSON versionado com todos os perfis da página", () => {
    const salvos = [perfil("p1", "Cadastro"), perfil("p2", "Login", [{ label: "Senha", selector: "#senha", dataType: "password" }])];
    const { transfer, deps } = montar({ salvos });

    transfer.exportProfilesFile();

    expect(downloadFile).toHaveBeenCalledTimes(1);
    const [conteudo, nome, tipo] = downloadFile.mock.calls[0];
    expect(nome).toMatch(/^fakedata-perfis-\d{4}-\d{2}-\d{2}T[\d-]+Z\.json$/);
    expect(nome).not.toMatch(/[:.](?!json$)/);
    expect(tipo).toBe("application/json;charset=utf-8");
    const json = JSON.parse(conteudo);
    expect(json.version).toBe(1);
    expect(Number.isNaN(Date.parse(json.exportedAt))).toBe(false);
    expect(json.profiles).toEqual(salvos);
    expect(deps.setStatus).toHaveBeenCalledWith("2 perfil(is) exportado(s).");
  });
});

describe("importação de perfis", () => {
  it("ignora a chamada sem arquivo", () => {
    const { transfer, deps } = montar();

    transfer.importProfilesFile(undefined);

    expect(deps.setStatus).not.toHaveBeenCalled();
    expect(deps.readProfiles).not.toHaveBeenCalled();
  });

  it("pede para abrir uma página quando não há página ativa", () => {
    const { transfer, deps } = montar({ activeBaseUrl: "" });

    transfer.importProfilesFile(arquivoJson({ profiles: [perfil("p1", "Cadastro")] }));

    expect(deps.setStatus).toHaveBeenCalledWith("Abra uma página para importar os mapeamentos.");
    expect(deps.readProfiles).not.toHaveBeenCalled();
  });

  it("junta os perfis importados aos existentes, grava e atualiza a lista", async () => {
    const existente = perfil("p1", "Cadastro");
    const { transfer, deps, storage, proximoStatus } = montar({ salvos: [existente] });
    const status = proximoStatus();

    transfer.importProfilesFile(arquivoJson({ version: 1, profiles: [perfil("p2", "Login")] }));

    expect(await status).toBe("1 perfil(is) importado(s).");
    expect(storage[BASE_URL].map((p) => p.id)).toEqual(["p1", "p2"]);
    expect(deps.writeProfiles).toHaveBeenCalledWith(BASE_URL, storage[BASE_URL], expect.any(Function));
    expect(deps.updateSavedProfiles).toHaveBeenCalledWith(storage[BASE_URL]);
  });

  it("renomeia o id importado que colide com um perfil existente, sem sobrescrever", async () => {
    const existente = perfil("p1", "Original");
    const { transfer, storage, proximoStatus } = montar({ salvos: [existente] });
    const status = proximoStatus();

    transfer.importProfilesFile(arquivoJson({ profiles: [perfil("p1", "Importado"), perfil("p1", "Importado de novo")] }));
    await status;

    expect(storage[BASE_URL].map((p) => [p.id, p.name])).toEqual([
      ["p1", "Original"],
      ["p1-importado-1", "Importado"],
      ["p1-importado-2", "Importado de novo"]
    ]);
  });

  it("aceita arquivo com a lista de perfis na raiz e completa campos ausentes", async () => {
    const { transfer, storage, proximoStatus } = montar();
    const status = proximoStatus();

    transfer.importProfilesFile(arquivoJson([{ name: "Sem id", pageUrl: `${BASE_URL}/x`, fields: [{ selector: "#a" }] }]));
    await status;

    expect(storage[BASE_URL]).toEqual([{
      id: "perfil-1",
      name: "Sem id",
      pageUrl: `${BASE_URL}/x`,
      fields: [{ label: "Campo", selector: "#a", dataType: "text" }]
    }]);
  });

  it("só atualiza a lista depois que a gravação termina", async () => {
    const { transfer, deps, proximoStatus } = montar();
    let concluirGravacao;
    deps.writeProfiles.mockImplementation((_baseUrl, _profiles, callback) => { concluirGravacao = callback; });

    transfer.importProfilesFile(arquivoJson({ profiles: [perfil("p1", "Cadastro")] }));
    await vi.waitFor(() => expect(deps.writeProfiles).toHaveBeenCalled());

    expect(deps.updateSavedProfiles).not.toHaveBeenCalled();
    const status = proximoStatus();
    concluirGravacao();
    expect(await status).toBe("1 perfil(is) importado(s).");
    expect(deps.updateSavedProfiles).toHaveBeenCalledTimes(1);
  });

  it("sem writeProfiles, atualiza a lista em memória", async () => {
    const { transfer, deps, proximoStatus } = montar({ comWrite: false, salvos: [perfil("p1", "Cadastro")] });
    const status = proximoStatus();

    transfer.importProfilesFile(arquivoJson({ profiles: [perfil("p2", "Login")] }));

    expect(await status).toBe("1 perfil(is) importado(s).");
    expect(deps.updateSavedProfiles.mock.calls[0][0].map((p) => p.id)).toEqual(["p1", "p2"]);
  });

  it("mostra o erro e não grava nada quando o JSON é malformado", async () => {
    const { transfer, deps, storage, proximoStatus } = montar({ salvos: [perfil("p1", "Cadastro")] });
    const status = proximoStatus();

    transfer.importProfilesFile(arquivoJson("{ isto não é json"));

    expect(await status).toBe("Arquivo de perfis inválido: JSON malformado.");
    expect(deps.readProfiles).not.toHaveBeenCalled();
    expect(deps.writeProfiles).not.toHaveBeenCalled();
    expect(storage[BASE_URL].map((p) => p.id)).toEqual(["p1"]);
  });

  it("rejeita o arquivo inteiro quando um dos perfis é inválido", async () => {
    const { transfer, deps, proximoStatus } = montar();
    const status = proximoStatus();

    transfer.importProfilesFile(arquivoJson({ profiles: [perfil("p1", "Ok"), { pageUrl: `${BASE_URL}/x`, fields: [] }] }));

    expect(await status).toBe("Perfil 2: informe um nome.");
    expect(deps.writeProfiles).not.toHaveBeenCalled();
    expect(deps.updateSavedProfiles).not.toHaveBeenCalled();
  });

  it("rejeita JSON sem lista de perfis", async () => {
    const { transfer, deps, proximoStatus } = montar();
    const status = proximoStatus();

    transfer.importProfilesFile(arquivoJson({ version: 1 }));

    expect(await status).toBe("Arquivo de perfis inválido: lista de perfis ausente.");
    expect(deps.writeProfiles).not.toHaveBeenCalled();
  });

  it("avisa quando o arquivo não pode ser lido", () => {
    const { transfer, deps } = montar();
    class FileReaderComFalha {
      readAsText() {
        this.onerror();
      }
    }
    vi.stubGlobal("FileReader", FileReaderComFalha);
    try {
      transfer.importProfilesFile(arquivoJson({ profiles: [] }));
    } finally {
      vi.unstubAllGlobals();
    }

    expect(deps.setStatus).toHaveBeenCalledWith("Não foi possível ler o arquivo de perfis.");
    expect(deps.readProfiles).not.toHaveBeenCalled();
  });
});

describe("ida e volta", () => {
  it("o arquivo exportado é reimportado sem perda de dados", async () => {
    const salvos = [
      perfil("p1", "Cadastro", [
        { label: "E-mail", selector: "#email", dataType: "email", fixed: true, fixedValue: "qa@example.test" },
        { label: "CPF", selector: "#cpf", dataType: "cpf", locatorName: "cadastro-cpf-text" }
      ])
    ];
    const origem = montar({ salvos });
    origem.transfer.exportProfilesFile();
    const [conteudo] = downloadFile.mock.calls[0];

    const destino = montar({ salvos: [] });
    const status = destino.proximoStatus();
    destino.transfer.importProfilesFile(arquivoJson(conteudo));
    await status;

    expect(destino.storage[BASE_URL]).toEqual(salvos);
  });
});
