// Dados de apoio para empresas. CNAEs são códigos reais usados apenas como
// referência de formato em dados fictícios.

export const CNAES = [
  { codigo: "6201-5/01", descricao: "Desenvolvimento de programas de computador sob encomenda" },
  { codigo: "6202-3/00", descricao: "Desenvolvimento e licenciamento de programas de computador customizáveis" },
  { codigo: "6311-9/00", descricao: "Tratamento de dados, hospedagem na internet e atividades relacionadas" },
  { codigo: "7020-4/00", descricao: "Consultoria em gestão empresarial" },
  { codigo: "4711-3/02", descricao: "Comércio varejista de mercadorias em geral" },
  { codigo: "8599-6/04", descricao: "Treinamento em desenvolvimento profissional e gerencial" },
  { codigo: "8610-1/02", descricao: "Atividades de atendimento em pronto-socorro e unidades hospitalares" },
  { codigo: "4930-2/02", descricao: "Transporte rodoviário de carga, exceto produtos perigosos" },
  { codigo: "4120-4/00", descricao: "Construção de edifícios" },
  { codigo: "5611-2/01", descricao: "Restaurantes e similares" },
  { codigo: "7311-4/00", descricao: "Agências de publicidade" },
  { codigo: "6499-9/99", descricao: "Outras atividades financeiras não especificadas anteriormente" }
];

export const REGIMES_TRIBUTARIOS = ["Simples Nacional", "Lucro Presumido", "Lucro Real"];

export const PORTES_EMPRESA = ["ME", "EPP", "Ltda"];

export const STATUS_CADASTRAL = ["Ativa", "Baixada", "Suspensa", "Inapta"];

export const NOME_FANTASIA_SUFIXOS = [
  "Tech", "Digital", "Solutions", "Labs", "Group", "Brasil", "Hub", "Studio",
  "Consulting", "Services", "Prime", "Express"
];

export const FUNCIONARIOS_POR_PORTE = {
  ME: [1, 9],
  EPP: [10, 49],
  Ltda: [50, 500]
};
