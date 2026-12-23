// Limpeza dos endereços, nomes e seletores da aba Performance: nada que pareça dado pessoal,
// token ou valor de campo pode chegar ao relatório.
import { describe, expect, it } from "vitest";
import { MASKED_SEGMENT, createFieldValueCheck, isPlainIdentifier, reduceUrl, resourceLabel } from "../src/scripts/domain/perf-privacy.js";

const never = () => false;

describe("reduceUrl: partes que nunca entram", () => {
  it("tira query, fragmento, usuário e senha", () => {
    expect(reduceUrl("https://maria:senha@loja.test/vitrine?token=abc#cpf=1", never)).toBe("https://loja.test/vitrine");
  });

  it("mantém a porta e o nome de arquivos comuns", () => {
    expect(reduceUrl("http://127.0.0.1:8080/assets/banner-verao.png", never)).toBe("http://127.0.0.1:8080/assets/banner-verao.png");
    expect(reduceUrl("https://cdn.loja.test/lib/jquery-3.7.1.min.js?v=9", never)).toBe("https://cdn.loja.test/lib/jquery-3.7.1.min.js");
  });

  it("data:, blob: e outros esquemas ficam só com o tipo", () => {
    expect(reduceUrl("data:image/png;base64,U0VHUkVETw==", never)).toBe("data:");
    expect(reduceUrl("blob:https://loja.test/5f1c-segredo", never)).toBe("blob:");
    expect(reduceUrl("chrome-extension://abc/segredo.js", never)).toBe("chrome-extension:");
    expect(reduceUrl("javascript:alert('segredo')", never)).toBe("javascript:");
  });

  it("texto que não é URL vira vazio, em vez de passar inteiro", () => {
    expect(reduceUrl("maria@loja.test", never)).toBe("");
    expect(reduceUrl(null, never)).toBe("");
  });

  it("parâmetros dentro do caminho (;jsessionid=, chave=valor) saem", () => {
    expect(reduceUrl("https://loja.test/vitrine;jsessionid=A1B2C3/itens", never)).toBe("https://loja.test/vitrine/itens");
    expect(reduceUrl("https://loja.test/token=abc/itens", never)).toBe(`https://loja.test/${MASKED_SEGMENT}/itens`);
  });
});

describe("reduceUrl: tamanho", () => {
  it("corta endereço comprido demais, para caber no armazenamento", () => {
    expect(reduceUrl(`https://loja.test/${"pasta/".repeat(200)}`, never)).toHaveLength(301);
  });
});

describe("reduceUrl: segmentos que parecem dado", () => {
  it.each([
    ["e-mail", "maria.silva@exemplo.com"],
    ["e-mail codificado", "maria.silva%40exemplo.com"],
    ["e-mail codificado duas vezes", "maria%2540exemplo.com"],
    ["CPF com pontuação", "529.982.247-25"],
    ["CPF sem pontuação", "52998224725"],
    ["CNPJ", "11.222.333%2F0001-81"],
    ["telefone", "(11)98888-7777"],
    ["número", "42"],
    ["UUID", "3f2504e0-4f89-41d3-9a0c-0305e82c3301"],
    ["JWT", "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.abc"],
    ["codificação quebrada", "%E0%A4%A"],
    ["texto enorme", "a".repeat(81)]
  ])("%s vira :id", (_name, segment) => {
    expect(reduceUrl(`https://loja.test/x/${segment}/y`, never)).toBe(`https://loja.test/x/${MASKED_SEGMENT}/y`);
  });

  it("id longo, hash e UUID dentro do nome viram *, com o resto e a extensão", () => {
    expect(reduceUrl("https://loja.test/main.8f3a9c2b.js", never)).toBe("https://loja.test/main.*.js");
    expect(reduceUrl("https://loja.test/foto-3f2504e0-4f89-41d3-9a0c-0305e82c3301.png", never)).toBe("https://loja.test/foto-*.png");
    expect(reduceUrl("https://loja.test/aB3dE5fG9h", never)).toBe(`https://loja.test/${MASKED_SEGMENT}`);
    expect(reduceUrl("https://loja.test/sk_live_k3j9x2m1", never)).toBe(`https://loja.test/${MASKED_SEGMENT}`);
    expect(reduceUrl("https://loja.test/sessao_QWERTYUIOPASDFGHJKLZXCVBNM", never)).toBe(`https://loja.test/${MASKED_SEGMENT}`);
  });

  it("nome de arquivo com documento perde o nome inteiro e mantém a extensão", () => {
    expect(reduceUrl("https://loja.test/fotos/joao-silva-52998224725.jpg", never)).toBe(`https://loja.test/fotos/${MASKED_SEGMENT}.jpg`);
  });

  it("depois de uma pasta de pessoas ou de credencial, o segmento sai mesmo sem padrão", () => {
    expect(reduceUrl("https://loja.test/clientes/maria-silva", never)).toBe(`https://loja.test/clientes/${MASKED_SEGMENT}`);
    expect(reduceUrl("https://loja.test/usuarios/joao.png", never)).toBe(`https://loja.test/usuarios/${MASKED_SEGMENT}.png`);
    expect(reduceUrl("https://loja.test/reset-senha/abcdef", never)).toBe(`https://loja.test/reset-senha/${MASKED_SEGMENT}`);
    expect(reduceUrl("https://loja.test/user/app.js", never)).toBe("https://loja.test/user/app.js");
  });

  it.each([
    ["/verificar/kJhGfDsAqWeRtYuI", "/verificar/:id"],
    ["/reuniao/qwe-rtyu-iop", "/reuniao/:id"],
    ["/veiculos/ABC1D23", "/veiculos/:id"],
    ["/x/ABC1D23", "/x/:id"],
    ["/x/abc-1234", "/x/:id"],
    ["/x/pedido-12345", "/x/:id"],
    ["/x/ABC-1234", "/x/:id"],
    ["/reserva/XK9F2L", "/reserva/:id"],
    ["/x/XK9F2L", "/x/:id"],
    ["/x/kJhGfDsAqWeRtYuI", "/x/:id"],
    ["/x/sessao-kJhGfDsAqWeRtYuI", "/x/:id"],
    ["/x/qwrtplkjhgfdszxc", "/x/:id"],
    ["/x/５２９９８２２４７２５", "/x/:id"],
    ["/x/٥٢٩٩٨٢٢٤٧٢٥", "/x/:id"],
    ["/clientes//maria-silva", "/clientes//:id"],
    ["/clientes;v=1/maria-silva", "/clientes/:id"],
    ["/clientes/ativos/maria-silva", "/clientes/:id/:id"],
    ["/clientes/maria-silva.js", "/clientes/:id.js"],
    ["/clientesAtivos/maria-silva", "/clientesAtivos/:id"],
    ["/clientes/maria/pedidos/joana", "/clientes/:id/pedidos/:id"],
    ["/share/flamengo", "/share/:id"],
    ["/meet/abc", "/meet/:id"]
  ])("%s vira %s", (path, expected) => {
    expect(reduceUrl(`https://loja.test${path}`, never)).toBe(`https://loja.test${expected}`);
  });

  it.each([
    "/assets/js/ProductGalleryCarousel.js", "/js/getElementsByClassName.js", "/js/createBrowserRouter.js", "/api/listarProdutosDisponiveis",
    "/categorias/eletrodomesticos", "/js/internationalization.js", "/css/background-gradients.css", "/p/iphone-15-128gb",
    "/black-friday-2024", "/fonts/inter-latin-700.woff2", "/_next/static/chunks/framework.js", "/user/app.js", "/js/html2canvas.js", "/img/IMG_1234.jpg", "/p/air-fryer-4l-1500w"
  ])("%s continua legível", (path) => {
    expect(reduceUrl(`https://loja.test${path}`, never)).toBe(`https://loja.test${path}`);
  });

  it("subdomínio que parece identificador também sai", () => {
    expect(reduceUrl("https://52998224725.loja.test/a", never)).toBe("https://*.loja.test/a");
    expect(reduceUrl("https://3f2504e0-4f89-41d3-9a0c-0305e82c3301.loja.test/a", never)).toBe("https://*.loja.test/a");
  });

  it.each([
    ["/(S(lit3pyzstazrvabvlm2wsfgh))/pedido.aspx", "/:id/pedido.aspx"],
    ["/(X(1)S(lit3pyzstazrvabvlm2wsfgh))/pedido.aspx", "/:id/pedido.aspx"],
    ["/(A(x)F(abcd))/p.aspx", "/:id/p.aspx"],
    ["/x/LVXV-3OU0-0INQ-KXUF", "/x/:id"],
    ["/x/LVXV/3OU0/0INQ/KXUF", "/x/:id/:id/:id/:id"],
    ["/x/a2f-91b-c04", "/x/:id"],
    ["/x/kJhG!fDsAq2WeRt", "/x/:id"],
    ["/x/oErbbyiPP;TGmJ0B", "/x/:id"],
    ["/x/p.jsp;jsessionid=lit3pyzstazrvabvlm2wsfgh", "/x/p.jsp"],
    ["/x/arquivo.XQOUlUs_zZAGlmSdWBEoVYcV3AnPJGbD.js", "/x/arquivo.*_*.js"],
    ["/users/maria/token-joaosilva", "/users/:id/:id"],
    ["/users/maria/token/joaosilva", "/users/:id/token/:id"]
  ])("%s vira %s", (path, expected) => {
    expect(reduceUrl(`https://loja.test${path}`, never)).toBe(`https://loja.test${expected}`);
  });

  it.each(["/p/notebook-gamer-i5-16gb-512gb", "/p/smart-tv-55-4k-uhd", "/js/i18n.pt-BR.js", "/js/js-yaml.min.js", "/css/css-any-link.css", "/js/svg-html5.js", "/img/foto (1).png"])("%s continua legível", (path) => {
    expect(decodeURIComponent(reduceUrl(`https://loja.test${path}`, never))).toBe(`https://loja.test${path}`);
  });

  it("host local de duas partes é conferido; domínio registrado, não", () => {
    expect(reduceUrl("http://tok-9f8e7d6c5b4a.localhost:3000/a", never)).toBe("http://*.localhost:3000/a");
    expect(reduceUrl("http://loja.localhost/a", never)).toBe("http://loja.localhost/a");
    expect(reduceUrl("http://localhost:8080/a", never)).toBe("http://localhost:8080/a");
    expect(reduceUrl("https://abc123def4.com/a", never)).toBe("https://abc123def4.com/a");
  });

  it("segmento ou subdomínio igual ao valor de um campo da página sai", () => {
    const check = createFieldValueCheck(["Joana Prado", "vitrine-x"]);
    expect(reduceUrl("https://loja.test/perfis-publicos/joana.prado", check)).toBe(`https://loja.test/perfis-publicos/${MASKED_SEGMENT}`);
    expect(reduceUrl("https://joana.loja.test/vitrine-x/foto.png", check)).toBe(`https://*.loja.test/${MASKED_SEGMENT}/foto.png`);
  });
});

describe("createFieldValueCheck", () => {
  const check = createFieldValueCheck(["João da Silva", "529.982.247-25", "SP", "", "  ", null]);

  it.each(["joao-da-silva", "card-JOAO", "cliente_silva", "cpf-52998224725", "529.982.247-25", "sp"])("reconhece %s", (text) => {
    expect(check(text)).toBe(true);
  });

  it.each(["hero-banner", "da", "display", "esporte", "", "  "])("não acusa %s", (text) => {
    expect(check(text)).toBe(false);
  });

  it("reconhece um pedaço do valor (página que corta o texto)", () => {
    expect(createFieldValueCheck(["Avenida Paulista"])("aveni-dapau")).toBe(true);
  });
});

describe("isPlainIdentifier", () => {
  it.each(["hero-banner", "product-grid", "banner2", "app_main", "gradeDeProdutos"])("aceita %s", (value) => {
    expect(isPlainIdentifier(value)).toBe(true);
  });

  it.each(["maria@x.com", "cpf-52998224725", "id-1234", "8abc", "a b", "3f2504e0-4f89", "user-maria", "cliente_joana", "aB3dE5fG9h", "", "a".repeat(41), "sessao\"x"])("recusa %s", (value) => {
    expect(isPlainIdentifier(value)).toBe(false);
  });
});

describe("resourceLabel", () => {
  it("usa o nome do arquivo", () => {
    expect(resourceLabel("https://loja.test/a/banner.png")).toBe("banner.png");
  });

  it("sem nome aproveitável, usa o endereço sem o protocolo", () => {
    expect(resourceLabel("https://loja.test/fotos/:id.png")).toBe("loja.test/fotos/:id.png");
    expect(resourceLabel("https://loja.test/")).toBe("loja.test/");
    expect(resourceLabel("data:")).toBe("arquivo embutido na página");
    expect(resourceLabel("")).toBe("arquivo sem endereço");
  });
});
