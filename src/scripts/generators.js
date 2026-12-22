// Ponto de entrada público dos geradores. A implementação fica em ./generators/,
// dividida por domínio; este arquivo só reexporta a API usada pelo app e pelos testes.
export {
  pick,
  randomInt,
  digits,
  letters,
  randomWord,
  pad,
  normalizar
} from "./generators/core.js";
export {
  gerarInscricaoEstadual,
  gerarRG,
  cpf,
  validarCPF,
  cnpj,
  validarCNPJ,
  validarCnh,
  gerarCnh,
  gerarPis,
  validarPis,
  gerarCtps,
  gerarTituloEleitor,
  validarTituloEleitor,
  cpfInvalido,
  cnpjInvalido
} from "./generators/documents.js";
export {
  gerarEmailPessoa,
  gerarNomeFiliacao,
  gerarTelefoneCelular,
  gerarTelefoneFixo,
  gerarSegundoEmail,
  gerarWhatsapp,
  gerarNacionalidade,
  gerarNaturalidade,
  gerarEstadoCivil,
  gerarTipoSanguineo,
  gerarPesoAltura,
  gerarDataAdmissao,
  gerarDataNascimento,
  gerarNomeUsuario,
  parseAgeRange
} from "./generators/person.js";
export {
  gerarEmailEmpresa,
  gerarSite,
  gerarDataAbertura,
  gerarNomeFantasia,
  gerarCnae,
  gerarRegimeTributario,
  gerarPorte,
  gerarCapitalSocial,
  gerarNumeroFuncionarios,
  gerarInscricaoMunicipal,
  gerarAlvaraFuncionamento,
  gerarStatusCadastral,
  gerarSocios
} from "./generators/company.js";
export {
  gerarPlaca,
  validarPlaca,
  gerarAno,
  gerarCombustivel,
  gerarCambio,
  gerarPortas,
  gerarMotorizacao,
  gerarQuilometragem,
  gerarValorFipe,
  gerarDataFabricacao,
  gerarDataLicenciamento,
  gerarIpva,
  gerarDpvat,
  gerarSeguro,
  gerarChassi,
  validarChassi,
  gerarRenavam,
  validarRenavam
} from "./generators/vehicle.js";
export {
  gerarUuid,
  gerarIp,
  gerarMacAddress,
  gerarCoordenadas,
  gerarSenha,
  gerarTokenJwt,
  gerarApiKey,
  gerarUserAgent,
  gerarValorMascarado
} from "./generators/digital.js";
export {
  gerarDadosBancarios,
  gerarChavePix,
  validarLuhn,
  gerarCartaoCredito
} from "./generators/financial.js";
export {
  createGeneratorData,
  generateMappedValue,
  buildMappedRecord,
  pickMappedValue
} from "./generators/dataset.js";
