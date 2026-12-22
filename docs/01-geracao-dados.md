# Spec: Geração de Dados

## Visão Geral
Módulo responsável pela geração de dados fictícios realistas para testes de QA. Suporta 3 tipos principais: Pessoa, Veículo e Empresa.

## Tipos de Dados

### Pessoa
| Campo | Descrição | Formato/Validação |
|-------|-----------|-------------------|
| Nome | Nome completo (1 primeiro + 2 sobrenomes distintos) | Normalização NFD, sem duplicatas |
| CPF | 11 dígitos com dígitos verificadores | `000.000.000-00` ou numérico |
| RG | Registro Geral | `00.000.000-0` |
| Sexo | Feminino/Masculino | Enum |
| E-mail | pessoa.sobrenome{N}@provider | Providers: gmail, outlook, hotmail, yahoo, icloud |
| Telefone | Celular com DDD | `(DD) 9XXXX-XXXX` |
| Data Nasc. | Entre 1970-2003 | `DD/MM/AAAA` |
| Mãe/Pai | Nomes compostos | 2 sobrenomes distintos |
| CEP | CEP real da lista local (`data/real-ceps.js`), atualizado pela BrasilAPI | `00000-000` |
| Rua | Logradouro do mesmo CEP (bairro e número aleatório em linhas próprias). Chave `Endereço` na exportação e no histórico (ADR 013) | CEP geral (rua/bairro nulos): rua genérica e bairro "Centro" |
| Cidade/Estado | Do mesmo CEP, filtrado pela UF/cidade escolhida | 27 UFs com cidades reais |
| Latitude/Longitude | Do mesmo CEP (a BrasilAPI costuma devolver o centro do município) | 6 casas decimais |
| Profissão | Lista pré-definida | 15 opções |
| Renda | Valor monetário | `R$ X.XXX,00` |

### Veículo
| Campo | Descrição | Formato/Validação |
|-------|-----------|-------------------|
| Marca | Do catálogo (padrão ou custom) | Seleção aleatória |
| Modelo | Vinculado à marca | Seleção aleatória por marca |
| Placa | Mercosul (60%) ou antiga (40%) | `ABC1D23` ou `ABC-1234` |
| Chassi/VIN | 17 chars ISO 3779 | Check digit posição 9 válido |
| Ano | Faixa do modelo no catálogo (`DEFAULT_MODEL_YEARS`, 2017-2026) | `AAAA/AAAA` (ex.: `2024/2025`) |
| Cor | Lista pré-definida | 7 opções |
| UF | Estado | 27 UFs |

### Empresa
| Campo | Descrição | Formato/Validação |
|-------|-----------|-------------------|
| Razão Social | Nome + sufixo + tipo | `Nome Sufixo Tipo` |
| CNPJ | 14 dígitos (numérico/alfanumérico) | `00.000.000/0000-00` |
| Inscrição Estadual | Formato padrão | `000.000.000-00` |
| Data Abertura | 1980-2025 | `DD/MM/AAAA` |
| E-mail | contato{N}@provider | Providers padrão |
| Site | URL baseada no nome | `https://www.nome{N}.com.br` |
| Telefone | Fixo com DDD | `(DD) XXXX-XXXX` |
| Segmento | Lista pré-definida | 10 opções |
| CEP, Rua, Número, Bairro, Cidade, Estado | Mesmo endereço coerente de Pessoa (Rua com chave `Endereço` na exportação) | Igual pessoa |

## Catálogo de Veículos
- **Padrão**: 12 marcas com 1 modelo cada (Toyota Corolla, Volkswagen T-Cross, Chevrolet Onix, Honda Civic, Fiat Argo, Hyundai HB20, Nissan Kicks, Renault Kwid, Ford Ranger, Jeep Compass, Kia Sportage, BYD Dolphin)
- **Customizável**: CRUD via modal (Adicionar/Editar/Excluir marca/modelo)
- **Exibição no modal**: `buildVehicleCatalogView()` junta padrão e personalizado por marca, em ordem alfabética pt-BR; marcas e modelos padrão são só leitura (ADR 010)
- **Persistência**: `chrome.storage.local` (`fakedata-vehicle-catalog`)
- **Geração**: `mergeVehicleCatalogs()` junta padrão e personalizado por marca (sem diferenciar maiúsculas, sem repetir modelo); `pickVehicle` e `resolveVehicleContext` sorteiam nessa lista. Marcas padrão vêm primeiro, na ordem padrão, e as novas depois, na ordem salva (ADR 010)
- **Normalização**: Case-insensitive dedup de marcas e modelos (`normalizeVehicleCatalog`)

## Configurações do Usuário
- **UF**: 27 opções + "ALL" (persiste em `localStorage.fakedata-uf`)
- **Cidade**: sugestões por UF carregadas da BrasilAPI, com fallback para a lista local
- **CEP**: consulta explícita ou consulta automática na geração; endereços externos podem preencher CEP, UF, cidade, bairro e rua. CEP digitado tem prioridade sobre a lista de CEPs reais

## Endereços reais (BrasilAPI)
Módulos: `data/real-ceps.js` (lista), `domain/real-address.js` (sorteio puro, usa `random()`),
`domain/real-address-service.js` (consulta e controle de volume). Decisão em ADR 012.

1. Sorteia CEP(s) da lista para a UF/cidade escolhida (UF "ALL" = qualquer). Cidade digitada fora
   da lista: mantém a cidade, com rua/bairro genéricos e CEP aleatório (não há como saber um CEP
   real sem busca por cidade, que a BrasilAPI não oferece).
2. Só o clique em **Gerar** (Pessoa/Empresa) e **Preencher todos** com campos de endereço consultam
   `/cep/v2/{cep}`; gerações automáticas (abrir a extensão, trocar tipo/UF) e o preenchimento de um
   campo só usam a lista. Rua, bairro ou coordenadas nulos na resposta mantêm o valor da lista.
3. **Lotes**: até 5 CEPs distintos por geração (`BATCH_DISTINCT_CEP_LIMIT`); os registros reutilizam
   esses endereços em rodízio, cada um com outro número. Um lote de 100 faz no máximo 5 chamadas.
4. **Volume**: 1 s entre chamadas; 429 ou 5xx pausam as consultas por 5 min e 429 não é repetido;
   timeout/sem rede pausam por 30 s. Durante a pausa, usa a lista.
5. **Seed**: com seed nada vai para a rede; o sorteio na lista usa o `random()` semeado.
6. **Cache**: só em memória (o de `address-api.js`), CEP já consultado não gera nova chamada.

Para incluir CEPs na lista, consulte cada um uma vez em `/cep/v2` e copie os campos; não monte a
lista sorteando dígitos (varredura que a BrasilAPI pede para evitar). `tests/real-ceps.test.js`
confere formato, UF e se as cidades batem com `data/estados.js`.
- **CPF formatado**: Checkbox (persiste via callback `getCpfFormatted`)
- **CNPJ formatado**: Checkbox (`getCnpjFormatted`)
- **CNPJ alfanumérico**: Checkbox (`getCnpjAlphanumeric`)
- **Renavam**: sempre 11 dígitos sem pontuação (Portaria DENATRAN 27/2013); não há opção de formatação

## API Interna
```javascript
createGeneratorData({
  getState: () => Estado,
  ddds: string[],
  getCpfFormatted: () => boolean,
  getCnpjFormatted: () => boolean,
  getCnpjAlphanumeric: () => boolean,
  getVehicleCatalog: () => VehicleCatalogEntry[],
  // Endereço real da geração; padrão: sorteio na lista local (determinístico com seed)
  getRealAddress: (estado, cidadeDigitada) => RealAddress | null
})
```

Retorna objeto com `person`, `vehicle`, `company`, cada um com `context()` e `fields[]`.

```javascript
generateMappedValue(type, context, inputType, options)
// Para preenchimento de campos mapeados (content script)
// O Renavam é sempre gerado com 11 dígitos, sem pontuação.
```

## Conferência de documentos (`domain/document-check.js`)

Usada por **Conferir documento** (aba Gerar dados) e pensada para ser reaproveitada. Pura: sem DOM, rede, storage ou console.

```javascript
validateDocument(type, raw)
// → { type, value, length, valid: true | false | null, reason, expectedLength?, checkDigits?: { expected, informed } }
// type: DOCUMENT_TYPES (cpf, cnpj, cnh, pis, titulo-eleitor, renavam, chassi, placa, cartao, rg, inscricao-estadual)
// reason: VALIDATION_REASONS (valid, empty, unknown-type, invalid-characters, invalid-length,
//         repeated-characters, check-digit-mismatch, invalid-format, no-check-digit)
detectDocumentTypes(raw)          // todos os tipos em que o dígito fecha (sem RG/IE)
analyzeDocument(raw, mode)        // mode "auto" ou um tipo → { activeType, validTypes, candidates, result }
describeDocumentCheck(analysis)   // { tone, message, detail } em pt-BR para a interface
formatDocument(type, raw)         // máscara do tipo ou null; tipos sem máscara oficial saem sem pontuação
unformatDocument(type, raw)       // tira espaços, pontos, traços e barras
```

- Não há algoritmo novo: cada tipo usa o validador do gerador (`validarCPF`, `validarCNPJ`, `validarCnh`, `validarPis`, `validarTituloEleitor`, `validarRenavam`, `validarChassi`, `validarPlaca`, `validarLuhn`). O dígito esperado sai de testar, com o próprio validador, cada candidato das posições verificadoras (até 100)
- A pontuação é tirada antes de validar (o Renavam colado como `006.398.849-62` é conferido como `00639884962`); letras viram maiúsculas
- Sequência de um caractere só é `repeated-characters` em todos os tipos com dígito (o `validarPis` sozinho aceita `00000000000`)
- RG e IE: `valid: null` com `no-check-digit`; nunca são "válidos". Placa: só formato (`valid: true` sem dígito)
- PIS e Renavam usam os mesmos pesos: todo Renavam válido também fecha como PIS. Cartão só entra na detecção automática com 13, 15, 16 ou 19 dígitos, para o Luhn não aparecer por acaso em CNPJ (14) e título (12)

## Arquivos Relacionados
- `src/scripts/generators.js` - API pública (barrel)
- `src/scripts/generators/` - Implementação por domínio (`documents.js` concentra os dígitos verificadores)
- `src/scripts/data/estados.js` - UFs, cidades, DDDs (27 estados)
- `src/scripts/data/vehicle-catalog.js` - CRUD catálogo (puro, sem side effects)
- `src/scripts/data/mapping-types.js` - 33 tipos de mapeamento (MAPPING_TYPES)