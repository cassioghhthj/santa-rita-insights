import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import {
  Bar, BarChart, CartesianGrid, LabelList, Legend, Line, LineChart,
  ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { KpiCard } from "@/components/kpi-card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { brl } from "@/lib/format";
import { useGerencial, useMesesDisponiveis, type MesResumo, type CaixaLinha } from "@/lib/queries/gerencial";

export const Route = createFileRoute("/_authenticated/gerencial")({
  head: () => ({
    meta: [
      { title: "Gerencial — Santa Rita" },
      { name: "description", content: "Resumo gerencial mensal de vendas, compras e contas a receber." },
      { property: "og:title", content: "Gerencial — Santa Rita" },
      { property: "og:description", content: "Resumo gerencial mensal do Supermercado Santa Rita." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: GerencialPage,
});

const fmtD = (d: string) => new Date(d + "T00:00:00").toLocaleDateString("pt-BR");
const pctBr = (v: number | null) => (v == null ? "—" : `${v.toFixed(1).replace(".", ",")}%`);
function delta(a: number | null | undefined, b: number | null | undefined) {
  if (a == null || b == null || b === 0) return null;
  return ((a - b) / Math.abs(b)) * 100;
}
function mesLabel(m: string) {
  const [y, mm] = m.split("-").map(Number) as [number, number];
  const l = new Date(Date.UTC(y, mm - 1, 1)).toLocaleDateString("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" });
  return l.charAt(0).toUpperCase() + l.slice(1);
}

function GerencialPage() {
  const { data: mesesInfo } = useMesesDisponiveis();
  const [sel, setSel] = useState<string | null>(null);
  const mes = sel ?? mesesInfo?.padrao ?? null;
  const { data, isLoading, error } = useGerencial(mes);
  const a = data?.atual;
  const p = data?.anterior;

  return (
    <div className="space-y-6 p-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Gerencial</h1>
          <p className="text-sm text-muted-foreground">Resumo do mês com variação contra o mês anterior.</p>
        </div>
        <div className="flex items-center gap-3">
          <Select value={mes ?? undefined} onValueChange={setSel}>
            <SelectTrigger className="h-9 w-[190px]"><SelectValue placeholder="Mês" /></SelectTrigger>
            <SelectContent className="bg-popover">
              {(mesesInfo?.meses ?? []).map((m) => (
                <SelectItem key={m} value={m}>{mesLabel(m)}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          {a ? <span className="text-xs text-muted-foreground">{fmtD(a.from)} a {fmtD(a.to)}</span> : null}
        </div>
      </div>

      {error ? <div className="text-sm text-destructive">Erro: {(error as Error).message}</div> : null}

      {isLoading || !mesesInfo ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 9 }).map((_, i) => <Skeleton key={i} className="h-28" />)}
        </div>
      ) : !a || (a.totalVendas === 0 && a.totalCompras === 0 && a.recebido === 0 && a.caixa.totalSaidas === 0 && a.caixa.naoClassificados === 0) ? (
        <Card><CardContent className="py-12 text-center text-sm text-muted-foreground">Sem dados para este mês.</CardContent></Card>
      ) : (
        p ? <Conteudo a={a} p={p} /> : null
      )}
    </div>
  );
}

function Conteudo({ a, p }: { a: MesResumo; p: MesResumo }) {
  const melhor = a.melhorDia
    ? new Date(a.melhorDia.data + "T00:00:00").toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", weekday: "long" })
    : "";
  const cresceu = a.variacaoCarteira > 0;
  return (
    <>
      <section className="space-y-3">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Vendas</h2>
        <div className="grid gap-4 sm:grid-cols-3">
          <KpiCard label="Total do período" value={a.totalVendas} delta={delta(a.totalVendas, p.totalVendas)} />
          <KpiCard label="Média diária" value={a.mediaDiaria} delta={delta(a.mediaDiaria, p.mediaDiaria)} hint={`${a.diasComVenda} dias com venda`} />
          <KpiCard label="Melhor dia" value={a.melhorDia?.total ?? 0} delta={delta(a.melhorDia?.total, p.melhorDia?.total)} hint={melhor} />
        </div>
        <Card>
          <CardHeader><CardTitle className="text-base">Vendas por forma de pagamento</CardTitle></CardHeader>
          <CardContent>
            <div style={{ height: Math.max(200, a.porForma.length * 40) }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={a.porForma} layout="vertical" margin={{ left: 8, right: 170, top: 4, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" className="stroke-border" horizontal={false} />
                  <XAxis type="number" hide />
                  <YAxis type="category" dataKey="forma" width={130} fontSize={12} stroke="currentColor" className="text-muted-foreground" />
                  <Tooltip formatter={(v: number) => brl(v)} contentStyle={{ fontSize: 12 }} />
                  <Bar dataKey="total" fill="var(--primary)" radius={[0, 4, 4, 0]} isAnimationActive={false}>
                    <LabelList
                      dataKey="total"
                      position="right"
                      fontSize={11}
                      className="fill-foreground"
                      formatter={(v: number) => `${brl(v)} (${pctBr(a.totalFormas ? (v / a.totalFormas) * 100 : 0)})`}
                    />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
            <p className="mt-2 text-xs text-muted-foreground">
              Soma por forma: {brl(a.totalFormas)}. Pode divergir levemente do total por PDV, pois vem de relatórios distintos do ERP.
            </p>
          </CardContent>
        </Card>
      </section>

      <section className="space-y-3">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Compras</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <KpiCard label="Total comprado" value={a.totalCompras} hint={`mês anterior: ${brl(p.totalCompras)}`} />
          <KpiCard label="Compras ÷ Vendas" value={pctBr(a.comprasSobreVendas)} format="raw" hint={`mês anterior: ${pctBr(p.comprasSobreVendas)}`} />
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Contas a receber</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <KpiCard
            label="Saldo total em aberto"
            value={a.saldoAberto ?? 0}
            delta={delta(a.saldoAberto, p.saldoAberto)}
            hint={a.saldoData ? `posição de ${fmtD(a.saldoData).slice(0, 5)}` : "sem posição no mês"}
          />
          <KpiCard label="Recebido no período" value={a.recebido} delta={delta(a.recebido, p.recebido)} />
          <KpiCard label="Vendas a prazo no período" value={a.vendasPrazo} delta={delta(a.vendasPrazo, p.vendasPrazo)} />
          <KpiCard
            label="Variação da carteira"
            value={a.variacaoCarteira}
            valueClassName={cresceu ? "text-red-600" : "text-emerald-600"}
            hint={cresceu ? "carteira cresceu" : "carteira diminuiu"}
          />
          <KpiCard label="% das vendas a prazo" value={pctBr(a.pctPrazo)} format="raw" hint={`mês anterior: ${pctBr(p.pctPrazo)}`} />
        </div>
        <Card>
          <CardHeader><CardTitle className="text-base">Vendido a prazo × Recebido por dia</CardTitle></CardHeader>
          <CardContent className="h-80">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={a.diario} margin={{ left: 8, right: 8, top: 8, bottom: 8 }}>
                <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                <XAxis dataKey="dia" fontSize={12} stroke="currentColor" className="text-muted-foreground" />
                <YAxis tickFormatter={(v) => brl(Number(v)).replace("R$", "").trim()} fontSize={12} width={80} stroke="currentColor" className="text-muted-foreground" />
                <Tooltip formatter={(v: number) => brl(v)} labelFormatter={(d) => `Dia ${d}`} contentStyle={{ fontSize: 12 }} />
                <Legend />
                <Line type="monotone" dataKey="prazo" name="Vendido a prazo" stroke="var(--primary)" strokeWidth={2} dot={false} isAnimationActive={false} />
                <Line type="monotone" dataKey="recebido" name="Recebido" stroke="var(--chart-2)" strokeWidth={2} dot={false} isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      </section>
      <section className="space-y-3" aria-label="Caixa">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Caixa</h2>
        <div className="grid gap-4 sm:grid-cols-3">
          <KpiCard label="Entradas" value={a.caixa.totalEntradas} delta={delta(a.caixa.totalEntradas, p.caixa.totalEntradas)} />
          <KpiCard label="Saídas" value={a.caixa.totalSaidas} delta={delta(a.caixa.totalSaidas, p.caixa.totalSaidas)} neutralDelta />
          <KpiCard label="Saldo do período" value={a.caixa.saldo} delta={delta(a.caixa.saldo, p.caixa.saldo)}
            valueClassName={a.caixa.saldo > 0 ? "text-success" : a.caixa.saldo < 0 ? "text-destructive" : "text-muted-foreground"} />
        </div>
        <div className="grid items-start gap-4 lg:grid-cols-2">
          <CaixaTabela titulo="Entradas" linhas={a.caixa.entradas} total={a.caixa.totalEntradas} />
          <div className="space-y-3">
            <CaixaTabela titulo="Saídas" linhas={a.caixa.saidas} total={a.caixa.totalSaidas} />
            {a.caixa.debitosNaoClassificados > 0 ? (
              <p role="status" className="rounded-md border border-warning/30 bg-warning/10 p-3 text-sm text-warning">
                Faltam classificar {a.caixa.naoClassificados} lançamentos ({brl(a.caixa.debitosNaoClassificados)} em saídas).
                {" "}Conciliação do mês pendente — essas saídas já estão incluídas no saldo estimado, mas ainda não têm classificação.
              </p>
            ) : null}
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          Entradas vêm dos relatórios do ERP (vendas por forma + recebimentos); saídas vêm dos lançamentos do banco e do caixa.
          {" "}O saldo é uma estimativa gerencial, não o saldo bancário.
        </p>
      </section>
    </>
  );
}

function CaixaTabela({ titulo, linhas, total }: { titulo: string; linhas: CaixaLinha[]; total: number }) {
  return (
    <Card>
      <CardHeader><CardTitle className="text-base">{titulo}</CardTitle></CardHeader>
      <CardContent className="px-3 sm:px-6">
        <Table>
          <TableHeader><TableRow>
            <TableHead>Linha</TableHead><TableHead className="text-right">Valor</TableHead><TableHead className="text-right">%</TableHead>
          </TableRow></TableHeader>
          <TableBody>
            {linhas.map((linha) => (
              <TableRow key={linha.nome} className={cn(linha.valor === 0 && "text-muted-foreground/60",
                linha.nome === "A classificar" && "bg-warning/10 text-warning")}>
                <TableCell className="whitespace-normal">{linha.nome}</TableCell>
                <TableCell className="text-right tabular-nums whitespace-nowrap">{brl(linha.valor)}</TableCell>
                <TableCell className="text-right tabular-nums">{pctBr(total !== 0 ? linha.valor / total * 100 : 0)}</TableCell>
              </TableRow>
            ))}
            <TableRow className="font-bold">
              <TableCell>Total</TableCell><TableCell className="text-right tabular-nums whitespace-nowrap">{brl(total)}</TableCell>
              <TableCell className="text-right tabular-nums">{pctBr(total !== 0 ? 100 : 0)}</TableCell>
            </TableRow>
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}
