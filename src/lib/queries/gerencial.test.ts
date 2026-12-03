import { test } from "node:test";
import assert from "node:assert/strict";
import { calcularCaixa, CAIXA_CODIGOS, type CaixaCodigo, type CaixaLancamento } from "./gerencial";

const codigo = (id: string, cod: string, tipo = "despesa", entra_no_dre = true): CaixaCodigo =>
  ({ id, codigo: cod, nome: id, tipo, entra_no_dre });
const lancamento = (codigo_id: string | null, valor: number, tipo = "debito"): CaixaLancamento =>
  ({ codigo_id, valor, tipo });

test("exclui A Prazo sem distinguir acentos, caixa ou espaços", () => {
  const caixa = calcularCaixa(412736.43, [{ forma: " A PRÁZO ", total: 382175.87 }], [], []);
  assert.equal(caixa.totalEntradas, 412736.43);
});

test("normaliza formas principais e agrupa Cheque e Outros", () => {
  const caixa = calcularCaixa(0, [
    { forma: "DEBITO", total: 128411.32 }, { forma: "dinheiro", total: 123883.52 },
    { forma: "credito", total: 38402.22 }, { forma: "pix", total: 33484.47 },
    { forma: "Outros", total: 532.92 }, { forma: "Cheque", total: 7 },
  ], [], []);
  assert.deepEqual(caixa.entradas.slice(1).map((linha) => linha.valor),
    [128411.32, 123883.52, 38402.22, 33484.47, 539.92]);
});

for (const grupo of CAIXA_CODIGOS) {
  test(`mapeia ${grupo.codigos.join(", ")} para ${grupo.nome}`, () => {
    const plano = grupo.codigos.map((cod) => codigo(cod, cod));
    const caixa = calcularCaixa(0, [], plano.map((pc) => lancamento(pc.id, 10)), plano);
    assert.equal(caixa.saidas.find((linha) => linha.nome === grupo.nome)?.valor, plano.length * 10);
  });
}

test("saídas são débitos menos créditos sem valor absoluto", () => {
  const caixa = calcularCaixa(0, [], [lancamento("energia", 10), lancamento("energia", 30, "credito")],
    [codigo("energia", "2.13")]);
  assert.equal(caixa.saidas.find((linha) => linha.nome === "Energia")?.valor, -20);
  assert.equal(caixa.totalSaidas, -20);
});

test("retiradas são agrupadas por tipo e demais despesas por exclusão", () => {
  const caixa = calcularCaixa(0, [], [lancamento("retirada", 100), lancamento("demais", 40)],
    [codigo("retirada", "2.17", "retirada_lucros"), codigo("demais", "2.02")]);
  assert.equal(caixa.saidas.find((linha) => linha.nome === "Retiradas de lucro")?.valor, 100);
  assert.equal(caixa.saidas.find((linha) => linha.nome === "Demais")?.valor, 40);
  assert.equal(caixa.saidas.find((linha) => linha.nome.startsWith("Fornecedores"))?.valor, 0);
});

test("ignora receitas, transferências, ajustes e códigos fora do DRE", () => {
  const plano = [codigo("r", "1.01", "receita"), codigo("t", "2.17", "transferencia"),
    codigo("a", "2.13", "ajuste"), codigo("fora", "2.06", "despesa", false)];
  assert.equal(calcularCaixa(0, [], plano.map((pc) => lancamento(pc.id, 100)), plano).totalSaidas, 0);
});

test("A classificar soma só débitos mas conta débitos e créditos", () => {
  const caixa = calcularCaixa(100, [], [lancamento(null, 30), lancamento(null, 20, "credito")], []);
  assert.equal(caixa.naoClassificados, 2);
  assert.equal(caixa.debitosNaoClassificados, 30);
  assert.equal(caixa.totalSaidas, 30);
  assert.equal(caixa.saldo, 70);
});

test("mantém linhas zeradas Energia e Bônus Credi", () => {
  const caixa = calcularCaixa(0, [], [], []);
  assert.equal(caixa.saidas.find((linha) => linha.nome === "Energia")?.valor, 0);
  assert.equal(caixa.saidas.find((linha) => linha.nome === "Bônus Credi")?.valor, 0);
});

test("conferência novembro/2026 com valores lidos do banco", () => {
  const valores = [
    ["2.02", 4379.82], ["2.06", 9394.31], ["2.07", 1582.68], ["2.08", 625],
    ["2.09", 1746.94], ["2.10", 49.82], ["2.11", 123], ["2.12", 738.20],
    ["2.15", 64.34], ["2.16", 28597.62], ["2.17", 575240.55], ["2.19", 22922.47],
  ] as const;
  const lancs = valores.map(([cod, valor]) => lancamento(cod, valor));
  // 399 unclassified rows, with both debit and credit sums confirmed by SQL.
  lancs.push(lancamento(null, 59537.66), lancamento(null, 87298.46, "credito"),
    ...Array.from({ length: 397 }, () => lancamento(null, 0, "credito")));
  const caixa = calcularCaixa(412736.43, [
    { forma: "A Prazo", total: 382175.87 }, { forma: "Débito", total: 128411.32 },
    { forma: "Dinheiro", total: 123883.52 }, { forma: "Crédito", total: 38402.22 },
    { forma: "PIX", total: 33484.47 }, { forma: "Outros", total: 532.92 }, { forma: "Cheque", total: 7 },
  ], lancs, valores.map(([cod]) => codigo(cod, cod)));
  assert.deepEqual(caixa.saidas.map((linha) => Number(linha.valor.toFixed(2))),
    [604463.17, 22922.47, 9394.31, 2485.14, 0, 0, 0, 6199.66, 59537.66]);
  assert.equal(Number(caixa.totalEntradas.toFixed(2)), 737457.88);
  assert.equal(Number(caixa.totalSaidas.toFixed(2)), 705002.41);
  assert.equal(Number(caixa.saldo.toFixed(2)), 32455.47);
  assert.equal(caixa.naoClassificados, 399);
});