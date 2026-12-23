// Exemplos dos documentos exportados (Swagger, documentação da collection e HTML): dados falsos
// dos geradores da extensão, escolhidos pelo nome e pelo tipo do campo. Nada do que a página
// enviou ou recebeu entra aqui: a única entrada é a estrutura (nomes e tipos).
//
// Um registro só por exportação deixa o exemplo coerente (o mesmo nome, CPF e e-mail em todos
// os endpoints); os demais valores dependem da seed e do nome do campo, então a mesma captura
// gera sempre o mesmo exemplo em todos os formatos.
import { withSeed } from "./random-source.js";
import { DDDS } from "../data/estados.js";
import { buildMappedRecord, digits, gerarUuid, normalizar, pad, randomInt } from "../generators.js";

const PRODUCT_PARENT = /\b(produto|product|item|items|itens|categoria|category|plano|plan|servico|service|arquivo|file)s?\b/;

// "dataNascimento" / "data_nascimento" → "data nascimento".
function words(name) {
  return normalizar(String(name).replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[^\p{L}0-9]+/gu, " ")).trim();
}

const isoDate = (brazilian) => brazilian.split("/").reverse().join("-");

// Na ordem: a primeira regra que casa com o nome do campo vale.
const TEXT_RULES = [
  [/\bcpf\b/, (record) => record.cpf],
  [/\bcnpj\b/, (record) => record.cnpj],
  [/\brg\b/, (record) => record.rg],
  [/\bcnh\b/, (record) => record.cnh],
  [/\b(pis|pasep|nis)\b/, (record) => record.pis],
  [/\btitulo (de )?eleitor\b/, (record) => record.voterId],
  [/\be ?mail\b/, (record) => record.email],
  [/\bwhats ?app\b/, (record) => record.whatsapp],
  [/\b(telefone|celular|fone|phone|mobile|tel)\b/, (record) => record.phone],
  [/\b(cep|zip|postal)\b/, (record) => record.cep],
  [/\b(bairro|neighborhood|district)\b/, (record) => record.neighborhood],
  [/\b(cidade|city|municipio)\b/, (record) => record.city],
  [/\buf\b/, (record) => record.state.slice(0, 2)],
  [/\b(estado|state|province)\b/, (record) => record.state.slice(5)],
  [/\b(rua|logradouro|endereco|address|street)\b/, (record) => record.address],
  [/\bcomplemento\b/, () => "Apto 12"],
  [/\bnumero\b/, (record) => record.number],
  [/\b(empresa|company|razao social)\b/, (record) => record.company],
  [/\b(fantasia|trade name)\b/, (record) => record.tradeName],
  [/\b(usuario|username|user name|login)\b/, (record) => record.username],
  [/\b(sobrenome|last name|surname)\b/, (record) => record.name.split(" ").slice(1).join(" ")],
  [/\b(primeiro nome|first name)\b/, (record) => record.name.split(" ")[0]],
  [/\b(mae|mother)\b/, (record) => record.mother],
  [/\b(pai|father)\b/, (record) => record.father],
  [/\b(nome|name)\b/, (record, { parent }) => (PRODUCT_PARENT.test(words(parent)) ? "Exemplo A" : record.name)],
  [/\b(profissao|cargo|job|occupation)\b/, (record) => record.profession],
  [/\b(sexo|genero|gender)\b/, (record) => record.gender],
  [/\b(nacionalidade|nationality)\b/, (record) => record.nationality],
  [/\b(placa|plate)\b/, (record) => record.plate],
  [/\b(chassi|vin)\b/, (record) => record.chassi],
  [/\brenavam\b/, (record) => record.renavam],
  [/\b(marca|brand)\b/, (record) => record.brand],
  [/\b(modelo|model)\b/, (record) => record.model],
  [/\b(cor|color)\b/, (record) => record.color],
  [/\b(agencia)\b/, (record) => record.bankAgency],
  [/\b(conta|account)\b/, (record) => record.bankAccount],
  [/\b(banco|bank)\b/, (record) => record.bank],
  [/\bpix\b/, (record) => record.cpf],
  [/\b(cartao|card)\b/, (record) => record.creditCard],
  [/\b(latitude|lat)\b/, (record) => record.latitude],
  [/\b(longitude|lng|lon)\b/, (record) => record.longitude],
  [/\bip\b/, (record) => record.ip],
  [/\b(uuid|guid|request id|correlation id|trace id)\b/, () => gerarUuid()],
  [/\b(url|uri|link|href|site|website)\b/, () => "https://www.exemplo.com.br"],
  [/\b(descricao|description|observacao|observacoes|mensagem|message|titulo|title|comentario|comment|texto|text|erro|error|motivo|reason)\b/, () => "Texto de exemplo"],
  [/\b(moeda|currency)\b/, () => "BRL"],
  [/\b(codigo|code|sku|protocolo)\b/, () => `COD-${digits(4)}`],
  [/\b(id|ids)\b/, () => `id-${digits(4)}`],
  [/\b(data|date|nascimento|birth ?date)\b/, () => exampleDate()],
  [/\b(at|em)$/, () => `${exampleDate()}T10:30:00Z`]
];

const NUMBER_RULES = [
  [/\bcpf\b/, (record) => Number(record.cpf.replace(/\D/g, ""))],
  [/\bcnpj\b/, (record) => Number(record.cnpj.replace(/\D/g, ""))],
  [/\bcep\b/, (record) => Number(record.cep.replace(/\D/g, ""))],
  [/\b(latitude|lat)\b/, (record) => Number(record.latitude)],
  [/\b(longitude|lng|lon)\b/, (record) => Number(record.longitude)],
  [/\b(idade|age)\b/, () => randomInt(18, 80)],
  [/\b(ano|year)\b/, () => randomInt(2018, 2025)],
  [/\b(pagina|page)\b/, () => 1],
  [/\b(limite|limit|size|per page|tamanho)\b/, () => 20],
  [/\b(quantidade|qtd|qty|quantity|count)\b/, () => randomInt(1, 10)],
  [/\bexpires? in\b/, () => 3600],
  [/\b(timestamp|expires?|iat|exp)\b/, () => 1767225600]
];

// Data fixa em 2025, para o exemplo não mudar com o dia da exportação.
function exampleDate() {
  return `2025-${pad(randomInt(1, 12))}-${pad(randomInt(1, 28))}`;
}

function matchRule(rules, name) {
  const text = words(name);
  const rule = rules.find(([pattern]) => pattern.test(text));
  return rule ? rule[1] : null;
}

/**
 * Gerador de exemplos de uma exportação.
 * @param {string} seed a mesma seed gera os mesmos exemplos
 */
export function createExamples(seed) {
  const record = withSeed(`${seed}:registro`, () => buildMappedRecord(undefined, { ddds: DDDS }));
  // Domínio reservado para exemplos no lugar de um provedor real.
  record.email = record.email.replace(/@.*$/, "@exemplo.com.br");

  function scalar(type, name, parent) {
    // O nome entra na seed: o mesmo campo tem o mesmo valor em todos os endpoints.
    return withSeed(`${seed}:${type}:${words(name)}`, () => {
      if (type === "null") return null;
      if (type === "boolean") return true;
      if (type === "uuid") return gerarUuid();
      if (type === "date") return /nascimento|birth/.test(words(name)) ? isoDate(record.birthDate) : exampleDate();
      if (type === "date-time") return `${exampleDate()}T${pad(randomInt(8, 18))}:30:00Z`;
      if (type === "integer" || type === "number") {
        const rule = matchRule(NUMBER_RULES, name);
        if (rule) return rule(record);
        return type === "integer" ? randomInt(1, 999) : Number(`${randomInt(10, 999)}.${randomInt(1, 9)}${randomInt(1, 9)}`);
      }
      const rule = matchRule(TEXT_RULES, name);
      return rule ? rule(record, { parent }) : "exemplo";
    });
  }

  /**
   * Exemplo de uma estrutura. `secret(nome)` devolve o texto a usar num campo de credencial, ou
   * null quando o campo não é credencial.
   */
  function build(shape, { name = "", parent = "", secret = () => null } = {}) {
    if (!shape) return undefined;
    const type = shape.types.find((item) => item !== "null") || "null";
    if (type === "object") {
      const entries = (shape.props || []).map(([key, node]) => [key, build(node, { name: key, parent: name || parent, secret })]);
      if (shape.extra) entries.push(["chave", build(shape.extra, { name: "valor", parent: name || parent, secret })]);
      return Object.fromEntries(entries);
    }
    if (type === "array") return shape.items ? [build(shape.items, { name, parent, secret })] : [];
    if (type === "binary") return name ? "(arquivo)" : undefined;
    return (type === "null" ? null : secret(name)) ?? scalar(type, name, parent);
  }

  return { build };
}
