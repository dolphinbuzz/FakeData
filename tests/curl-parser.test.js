import { describe, expect, it } from "vitest";
import { parseCurl } from "../src/scripts/domain/curl-parser.js";
import { buildCurl, sanitizeCapturedRequest } from "../src/scripts/domain/endpoint-capture.js";

function ok(text) {
  const result = parseCurl(text);
  if (!result.ok) throw new Error(`esperava sucesso, veio erro: ${result.error}`);
  return result.request;
}

function fails(text) {
  const result = parseCurl(text);
  expect(result.ok).toBe(false);
  return result.error;
}

describe("parseCurl: URL, método e aspas", () => {
  it("lê um GET simples sem aspas", () => {
    expect(ok("curl https://api.example.test/users")).toEqual({
      method: "GET",
      url: "https://api.example.test/users",
      headers: [],
      body: null,
      formData: null
    });
  });

  it("aceita -X, --request, -XPOST colado e --request=PUT", () => {
    expect(ok("curl -X DELETE 'https://a.test/x'").method).toBe("DELETE");
    expect(ok("curl --request patch 'https://a.test/x'").method).toBe("PATCH");
    expect(ok("curl -XPOST 'https://a.test/x'").method).toBe("POST");
    expect(ok("curl --request=PUT 'https://a.test/x'").method).toBe("PUT");
  });

  it("usa POST quando há corpo sem -X e HEAD com -I", () => {
    expect(ok("curl https://a.test/x -d 'a=1'").method).toBe("POST");
    expect(ok("curl -I https://a.test/x").method).toBe("HEAD");
    expect(ok("curl -X PUT https://a.test/x -d 'a=1'").method).toBe("PUT");
  });

  it("aceita a URL em --url e em qualquer posição", () => {
    expect(ok("curl -H 'A: 1' --url https://a.test/x").url).toBe("https://a.test/x");
    expect(ok("curl -H 'A: 1' https://a.test/y -X POST").url).toBe("https://a.test/y");
    expect(ok("curl -- https://a.test/z").url).toBe("https://a.test/z");
  });

  it("interpreta aspas simples, duplas, escapes de shell e $'...'", () => {
    expect(ok("curl 'https://a.test/x?q=it'\\''s'").url).toBe("https://a.test/x?q=it's");
    expect(ok('curl "https://a.test/x?q=\\"aspas\\"&b=\\\\"').url).toBe('https://a.test/x?q="aspas"&b=\\');
    expect(ok("curl https://a.test/x\\?a=1\\&b=2").url).toBe("https://a.test/x?a=1&b=2");
    expect(ok("curl $'https://a.test/x' --data-raw $'linha1\\nlinha2 \\'q\\' \\x41\\u00e9'").body).toBe("linha1\nlinha2 'q' Aé");
  });

  it("junta continuações com \\ e quebras de linha (LF e CRLF)", () => {
    const text = "curl -X POST \\\n  'https://a.test/x' \\\r\n  -H 'Content-Type: application/json' \\\n  --data-raw '{\"a\":1}'";
    expect(ok(text)).toEqual({
      method: "POST",
      url: "https://a.test/x",
      headers: [["Content-Type", "application/json"]],
      body: '{"a":1}',
      formData: null
    });
  });

  it("mantém quebras de linha dentro de aspas", () => {
    expect(ok("curl https://a.test/x --data-raw 'a\nb'").body).toBe("a\nb");
  });

  it("aceita curl.exe e ignora espaços nas pontas", () => {
    expect(ok("  curl.exe https://a.test/x  \n").url).toBe("https://a.test/x");
  });
});

describe("parseCurl: headers, corpo, formulário e autenticação", () => {
  it("lê -H, --header e -H colado, preservando o valor depois do primeiro dois-pontos", () => {
    expect(ok("curl https://a.test -H 'Accept: application/json' --header 'X-Time: 10:30' -H'X-A:b'").headers).toEqual([
      ["Accept", "application/json"],
      ["X-Time", "10:30"],
      ["X-A", "b"]
    ]);
  });

  it("junta vários -d/--data/--data-binary com &", () => {
    expect(ok("curl https://a.test -d a=1 --data b=2 --data-binary c=3 --data-ascii d=4").body).toBe("a=1&b=2&c=3&d=4");
  });

  it("--data-raw não interpreta @ (literal)", () => {
    expect(ok("curl https://a.test --data-raw '@literal'").body).toBe("@literal");
  });

  it("lê --form (texto e @arquivo) e --form-string", () => {
    expect(ok("curl https://a.test --form 'nome=Ana' --form 'foto=@a.png' --form-string 'bio=@nao-e-arquivo'").formData).toEqual([
      { key: "nome", value: "Ana", type: "text" },
      { key: "foto", value: "a.png", type: "file" },
      { key: "bio", value: "@nao-e-arquivo", type: "text" }
    ]);
  });

  it("-u vira Authorization Basic em base64 (UTF-8)", () => {
    expect(ok("curl -u 'qa:sénha' https://a.test").headers).toEqual([["Authorization", `Basic ${Buffer.from("qa:sénha").toString("base64")}`]]);
  });

  it("-A, -e e -b viram headers", () => {
    expect(ok("curl https://a.test -A 'Bot/1' -e https://ref.test -b 'sid=1'").headers).toEqual([
      ["User-Agent", "Bot/1"],
      ["Referer", "https://ref.test"],
      ["Cookie", "sid=1"]
    ]);
  });

  it("ignora opções que não mudam a requisição (--globoff, --compressed, -sSL, -k, -o, --max-time)", () => {
    const request = ok("curl --globoff --compressed -sSL -k -g -o saida.json --max-time 5 -m 3 --connect-timeout 2 'https://a.test/{{x}}'");
    expect(request.url).toBe("https://a.test/{{x}}");
    expect(request.method).toBe("GET");
  });
});

describe("parseCurl: erros claros", () => {
  it.each([
    ["", /comando vazio/i],
    ["wget https://a.test", /começar com curl/i],
    ["curl -H 'A: 1'", /sem URL/i],
    ["curl 'https://a.test", /aspas simples sem fechar/i],
    ['curl "https://a.test', /aspas duplas sem fechar/i],
    ["curl $'https://a.test", /aspas.*sem fechar/i],
    ["curl https://a.test --proxy http://p", /opção não suportada: --proxy/i],
    ["curl https://a.test -Z", /opção não suportada: -Z/i],
    ["curl https://a.test -X", /-X precisa de um valor/i],
    ["curl https://a.test https://b.test", /mais de uma URL/i],
    ["curl ftp://a.test/x", /http:\/\/ ou https:\/\//i],
    ["curl a.test/x", /http:\/\/ ou https:\/\//i],
    ["curl https://a.test -H 'SemDoisPontos'", /header inválido/i],
    ["curl https://a.test -d @corpo.json", /arquivo/i],
    ["curl https://a.test --data-binary @corpo.bin", /arquivo/i],
    ["curl https://a.test -F 'a=<texto.txt'", /arquivo/i],
    ["curl https://a.test -F 'semigual'", /campo de formulário inválido/i],
    ["curl https://a.test -d a=1 -F b=2", /misturar/i],
    ["curl https://a.test -b cookies.txt", /arquivo de cookies/i],
    ["curl -u qa https://a.test", /usuario:senha/i],
    ["curl https://a.test | sh", /fora de aspas: \|/i],
    ["curl https://a.test; rm -rf x", /fora de aspas: ;/i],
    ["curl https://a.test/$HOME", /expansão do shell/i],
    ['curl "https://a.test/$(id)"', /expansão do shell/i],
    ["curl https://a.test -X 'GET POST'", /método inválido/i],
    ["curl https://a.test\\", /barra invertida no fim/i]
  ])("%j → erro", (text, message) => {
    expect(fails(text)).toMatch(message);
  });
});

describe("parseCurl: ida e volta com buildCurl", () => {
  const samples = [
    { type: "fetch", method: "GET", url: "https://app.test/api/users/42?page=2&token=abc", headers: [["Authorization", "Bearer real"], ["Accept", "application/json"]] },
    { type: "fetch", method: "POST", url: "https://app.test/api/login", headers: [["Content-Type", "application/json"]], body: '{"email":"qa@teste.com","password":"123","nota":"it\'s $HOME `x`"}' },
    { type: "xhr", method: "PUT", url: "https://app.test/api/form", headers: [["Content-Type", "application/x-www-form-urlencoded"]], body: "a=1&senha=2&c=%20" },
    { type: "fetch", method: "POST", url: "https://cdn.test:8443/upload", headers: [], formData: [{ key: "nome", value: "Ana", type: "text" }, { key: "arquivo", value: "a.png", type: "file" }, { key: "token", value: "x", type: "text" }] },
    { type: "fetch", method: "DELETE", url: "https://app.test/api/items/1", headers: [["Cookie", "sid=1"], ["X-Csrf-Token", "t"]] },
    { type: "fetch", method: "PATCH", url: "https://app.test/api/texto", headers: [["Content-Type", "text/plain"]], body: "linha 1\nlinha 2\t'aspas'" }
  ];

  it.each(samples.map((raw) => [`${raw.method} ${raw.url}`, raw]))("%s: gerar → parsear → gerar dá o mesmo cURL", (_label, raw) => {
    const sample = sanitizeCapturedRequest(raw);
    for (const mode of ["mask", "remove"]) {
      const curl = buildCurl(sample, mode);
      const parsed = ok(curl);
      const again = sanitizeCapturedRequest({ type: "fetch", ...parsed }, { keepPlaceholders: true });
      expect(buildCurl(again)).toBe(curl);
    }
  });
});
