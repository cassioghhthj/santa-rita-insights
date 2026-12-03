import { useQuery } from "@tanstack/react-query";
import { supabase, EMPRESA_ID, supabaseConfigured } from "@/lib/supabase";
import { fetchAllPages } from "@/lib/queries/paginate";
import { fetchVendasPrazoAgg, type VendaPrazoAgg } from "@/lib/queries/contas-receber";

export const CAIXA_CODIGOS = [
  { nome: "Fornecedores (boletos e cheques)", codigos: ["2.17", "2.16", "2.08", "2.01"] },
  { nome: "Cartão de crédito", codigos: ["2.19"] },
  { nome: "Impostos", codigos: ["2.06"] },
  { nome: "Empréstimos e consórcio", codigos: ["2.12", "2.09"] },
  { nome: "Energia", codigos: ["2.13"] },
  { nome: "Bônus Credi", codigos: ["2.14"] },
] as const;

export interface CaixaLancamento {
  codigo_id: string | null;
  tipo: string;
  valor: number | null;
}

export interface CaixaCodigo {
  id: string;
  codigo: string;
  nome: string;
  tipo: string;
  entra_no_dre: boolean;
}

export interface CaixaLinha { nome: string; valor: number }
export interface CaixaResumo {
  entradas: CaixaLinha[];
  saidas: CaixaLinha[];
  totalEntradas: number;
  totalSaidas: number;
  saldo: number;
  naoClassificados: number;
  debitosNaoClassificados: number;
}

const normalizarForma = (forma: string) => forma.normalize("NFD")
  .replace(/[\u0300-\u036f]/g, "").trim().replace(/\s+/g, " ").toLowerCase();

/** Only transaction content affects totals; no writes or account/status exclusions. */
export function calcularCaixa(
  recebido: number,
  porForma: { forma: string; total: number }[],
  lancamentos: CaixaLancamento[],
  plano: CaixaCodigo[],
): CaixaResumo {
  const formas = new Map([['Débito', 0], ['Dinheiro', 0], ['Crédito', 0], ['PIX', 0], ['Outros', 0]]);
  for (const linha of porForma) {
    const forma = normalizarForma(linha.forma);
    if (forma === "a prazo") continue;
    const nome = forma === "debito" ? "Débito" : forma === "credito" ? "Crédito"
      : forma === "dinheiro" ? "Dinheiro" : forma === "pix" ? "PIX" : "Outros";
    formas.set(nome, (formas.get(nome) ?? 0) + linha.total);
  }
  const entradas = [{ nome: "Recebimentos de clientes", valor: recebido },
    ...[...formas].map(([nome, valor]) => ({ nome, valor }))];
  const grupos = new Map<string, number>([
    ...CAIXA_CODIGOS.map((grupo): [string, number] => [grupo.nome, 0]),
    ["Retiradas de lucro", 0], ["Demais", 0], ["A classificar", 0],
  ]);
  const codigos = new Map(plano.map((codigo) => [codigo.id, codigo]));
  let naoClassificados = 0;
  let debitosNaoClassificados = 0;
  for (const linha of lancamentos) {
    const valor = Number(linha.valor ?? 0);
    if (linha.codigo_id === null) {
      naoClassificados++;
      if (linha.tipo === "debito") debitosNaoClassificados += valor;
      continue;
    }
    const codigo = codigos.get(linha.codigo_id);
    if (!codigo?.entra_no_dre || !["despesa", "retirada_lucros"].includes(codigo.tipo)) continue;
    const grupo = codigo.tipo === "retirada_lucros" ? "Retiradas de lucro"
      : CAIXA_CODIGOS.find((g) => g.codigos.some((c) => c === codigo.codigo))?.nome ?? "Demais";
    const liquido = linha.tipo === "debito" ? valor : linha.tipo === "credito" ? -valor : 0;
    grupos.set(grupo, (grupos.get(grupo) ?? 0) + liquido);
  }
  grupos.set("A classificar", debitosNaoClassificados);
  const saidas = [...grupos].map(([nome, valor]) => ({ nome, valor }));
  const totalEntradas = entradas.reduce((total, linha) => total + linha.valor, 0);
  const totalSaidas = saidas.reduce((total, linha) => total + linha.valor, 0);
  return { entradas, saidas, totalEntradas, totalSaidas, saldo: totalEntradas - totalSaidas,
    naoClassificados, debitosNaoClassificados };
}

export interface MesResumo {
  from: string;
  to: string;
  totalVendas: number;
  diasComVenda: number;
  mediaDiaria: number;
  melhorDia: { data: string; total: number } | null;
  porForma: { forma: string; total: number; pct: number }[];
  totalFormas: number;
  totalCompras: number;
  comprasSobreVendas: number | null;
  saldoAberto: number | null;
  saldoData: string | null;
  recebido: number;
  vendasPrazo: number;
  variacaoCarteira: number;
  pctPrazo: number | null;
  diario: { dia: string; prazo: number; recebido: number }[];
  caixa: CaixaResumo;
}

export interface GerencialData {
  atual: MesResumo;
  anterior: MesResumo;
}

export function monthRange(mes: string) {
  const [y, m] = mes.split("-").map(Number) as [number, number];
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${mes}-01`, to: `${mes}-${String(last).padStart(2, "0")}`, days: last };
}

export function prevMonth(mes: string) {
  const [y, m] = mes.split("-").map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 2, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

async function fetchMes(mes: string, prazo: VendaPrazoAgg[]): Promise<MesResumo> {
  const { from, to, days } = monthRange(mes);
  const [pdv, pag, comp, rec, refRow, lancamentos, plano] = await Promise.all([
    fetchAllPages<{ data: string; total_venda: number | null }>((a, b) =>
      supabase.from("vendas_por_pdv").select("data, total_venda").eq("empresa_id", EMPRESA_ID)
        .gte("data", from).lte("data", to).order("id", { ascending: true }).range(a, b),
    ),
    fetchAllPages<{ forma_pagamento: string | null; valor_vendido: number | null }>((a, b) =>
      supabase.from("vendas_por_forma_pagamento").select("forma_pagamento, valor_vendido")
        .eq("empresa_id", EMPRESA_ID).gte("data", from).lte("data", to)
        .order("id", { ascending: true }).range(a, b),
    ),
    fetchAllPages<{ valor_total: number | null }>((a, b) =>
      supabase.from("compras_analitico").select("valor_total").eq("empresa_id", EMPRESA_ID)
        .gte("data", from).lte("data", to).order("id", { ascending: true }).range(a, b),
    ),
    fetchAllPages<{ data_liquidacao: string | null; valor_liquidado: number | null }>((a, b) =>
      supabase.from("contas_recebidas").select("data_liquidacao, valor_liquidado")
        .eq("empresa_id", EMPRESA_ID).gte("data_liquidacao", from).lte("data_liquidacao", to)
        .order("id", { ascending: true }).range(a, b),
    ),
    supabase.from("contas_a_receber").select("data_referencia").eq("empresa_id", EMPRESA_ID)
      .gte("data_referencia", from).lte("data_referencia", to)
      .order("data_referencia", { ascending: false }).limit(1).maybeSingle(),
    fetchAllPages<CaixaLancamento>((a, b) =>
      supabase.from("lancamentos_financeiros").select("codigo_id, tipo, valor")
        .eq("empresa_id", EMPRESA_ID).gte("data", from).lte("data", to)
        .order("id", { ascending: true }).range(a, b),
    ),
    fetchAllPages<CaixaCodigo>((a, b) =>
      supabase.from("plano_contas_financeiro").select("id, codigo, nome, tipo, entra_no_dre")
        .eq("empresa_id", EMPRESA_ID).order("id", { ascending: true }).range(a, b),
    ),
  ]);
  if (refRow.error) throw refRow.error;
  const saldoData = (refRow.data?.data_referencia as string | undefined) ?? null;
  let saldoAberto: number | null = null;
  if (saldoData) {
    const rows = await fetchAllPages<{ saldo_devedor: number | null }>((a, b) =>
      supabase.from("contas_a_receber").select("saldo_devedor").eq("empresa_id", EMPRESA_ID)
        .eq("data_referencia", saldoData).order("id", { ascending: true }).range(a, b),
    );
    saldoAberto = rows.reduce((s, r) => s + Number(r.saldo_devedor ?? 0), 0);
  }

  const dayMap = new Map<string, number>();
  for (const r of pdv) dayMap.set(r.data, (dayMap.get(r.data) ?? 0) + Number(r.total_venda ?? 0));
  const totalVendas = [...dayMap.values()].reduce((s, v) => s + v, 0);
  const diasComVenda = [...dayMap.values()].filter((v) => v > 0).length;
  let melhorDia: MesResumo["melhorDia"] = null;
  for (const [data, total] of dayMap) if (!melhorDia || total > melhorDia.total) melhorDia = { data, total };

  const formaMap = new Map<string, number>();
  for (const r of pag) {
    const k = r.forma_pagamento ?? "Outros";
    formaMap.set(k, (formaMap.get(k) ?? 0) + Number(r.valor_vendido ?? 0));
  }
  const totalFormas = [...formaMap.values()].reduce((s, v) => s + v, 0);
  const porForma = [...formaMap.entries()]
    .map(([forma, total]) => ({ forma, total, pct: totalFormas > 0 ? (total / totalFormas) * 100 : 0 }))
    .sort((a, b) => b.total - a.total);

  const totalCompras = comp.reduce((s, r) => s + Number(r.valor_total ?? 0), 0);

  const diario = Array.from({ length: days }, (_, i) => ({
    dia: String(i + 1).padStart(2, "0"), prazo: 0, recebido: 0,
  }));
  let recebido = 0;
  for (const r of rec) {
    const v = Number(r.valor_liquidado ?? 0);
    recebido += v;
    if (r.data_liquidacao) { const d = diario[Number(r.data_liquidacao.slice(8, 10)) - 1]; if (d) d.recebido += v; }
  }
  let vendasPrazo = 0;
  for (const v of prazo) {
    if (!v.data_compra || v.data_compra < from || v.data_compra > to) continue;
    vendasPrazo += v.valor_liquido;
    const d = diario[Number(v.data_compra.slice(8, 10)) - 1];
    if (d) d.prazo += v.valor_liquido;
  }

  return {
    from, to, totalVendas, diasComVenda,
    mediaDiaria: diasComVenda ? totalVendas / diasComVenda : 0,
    melhorDia, porForma, totalFormas, totalCompras,
    comprasSobreVendas: totalVendas > 0 ? (totalCompras / totalVendas) * 100 : null,
    saldoAberto, saldoData, recebido, vendasPrazo,
    variacaoCarteira: vendasPrazo - recebido,
    pctPrazo: totalVendas > 0 ? (vendasPrazo / totalVendas) * 100 : null,
    diario,
    caixa: calcularCaixa(recebido, porForma, lancamentos, plano),
  };
}

export function useGerencial(mes: string | null) {
  return useQuery({
    queryKey: ["gerencial", mes],
    enabled: supabaseConfigured && Boolean(mes),
    staleTime: 300_000,
    queryFn: async (): Promise<GerencialData> => {
      if (!mes) throw new Error("Selecione um mês.");
      const prazo = await fetchVendasPrazoAgg();
      const [atual, anterior] = await Promise.all([fetchMes(mes, prazo), fetchMes(prevMonth(mes), prazo)]);
      return { atual, anterior };
    },
  });
}

/** Meses com dados em vendas_por_pdv, do mais recente ao mais antigo. */
export function useMesesDisponiveis() {
  return useQuery({
    queryKey: ["gerencial-meses"],
    enabled: supabaseConfigured,
    staleTime: 300_000,
    queryFn: async () => {
      const q = (asc: boolean) =>
        supabase.from("vendas_por_pdv").select("data").eq("empresa_id", EMPRESA_ID)
          .order("data", { ascending: asc }).limit(1).maybeSingle();
      const [a, b] = await Promise.all([q(true), q(false)]);
      if (a.error) throw a.error;
      if (b.error) throw b.error;
      const first = a.data?.data as string | undefined;
      const last = b.data?.data as string | undefined;
      if (!first || !last) return { meses: [] as string[], padrao: null as string | null };
      const meses: string[] = [];
      let cur = last.slice(0, 7);
      while (cur >= first.slice(0, 7)) { meses.push(cur); cur = prevMonth(cur); }
      const lastMes = last.slice(0, 7);
      const completo = last === monthRange(lastMes).to;
      const padrao = completo || meses.length < 2 ? lastMes : meses[1]!;
      return { meses, padrao };
    },
  });
}
