import { expect, test } from "@playwright/test";

// F30: filtros e ordenação da lista do investidor. A lista vem de um marketplace simulado nesta página.
const day = (offset: number) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return d.toISOString().slice(0, 10);
};
const item = (n: number, o: { rating: string; due: number; cents: number; uf: string; cat: string; dist: [string, string]; offers: number; mine?: boolean }) => ({
  receivable: {
    id: "rcv_f" + n, reference: "AGF-90" + n, status: "published",
    debtor: { alias: "Produtor Demo " + n, state: o.uf }, product: { category: o.cat, description: "Insumo " + n },
    amountCents: o.cents, currency: "BRL", dueDate: day(o.due), chain: { status: "confirmed" }, selectedOfferId: null,
    debtorConfirmation: { status: "confirmed" }, assignment: { status: "none" }, registry: { registryId: "REG-DEMO-00090" + n },
    listing: { status: "published" }, offerCount: o.offers, distributor: { id: o.dist[0], name: o.dist[1] },
    risk: { score: 700, rating: o.rating }, createdAt: "2026-12-0" + n + "T10:00:00.000Z", cropSeason: "2026/27", issueDate: "2026-10-01", termDays: 200,
  },
  registryId: "REG-DEMO-00090" + n, debtorAccepted: true, offerCount: o.offers, bestOffer: null,
  myOffer: o.mine ? { id: "ofr_" + n, netAmountCents: o.cents - 500000, spreadBps: 400 } : null,
});
const ITEMS = [
  item(1, { rating: "AA", due: 60, cents: 8_000_000, uf: "MT", cat: "fertilizer", dist: ["dst_a", "Distribuidora Demo"], offers: 0 }),
  item(2, { rating: "B", due: 150, cents: 30_000_000, uf: "GO", cat: "seed", dist: ["dst_b", "Agro Cerrado"], offers: 2, mine: true }),
  item(3, { rating: "E", due: 250, cents: 70_000_000, uf: "MT", cat: "crop_protection", dist: ["dst_a", "Distribuidora Demo"], offers: 1 }),
  item(4, { rating: "A", due: 120, cents: 45_000_000, uf: "PR", cat: "fertilizer", dist: ["dst_c", "Sul Insumos"], offers: 1, mine: true }),
];

test("investidor filtra por risco, prazo, valor, proposta e UF, com ordenação e estado na URL", async ({ page }, info) => {
  await page.route("**/api/v1/marketplace**", (route) => route.fulfill({ json: { isSimulated: true, disclaimer: "Simulação.", items: ITEMS } }));
  await page.goto("/financiador");
  // No celular, o painel começa recolhido.
  if (info.project.name === "mobile") await page.getByTestId("filter-toggle").click();
  const count = page.getByTestId("filter-count");
  await expect(count).toHaveText("4 de 4 recebíveis");
  // Ordem padrão: vencimento mais próximo.
  await expect(page.getByTestId("market-list").locator("li").first()).toContainText("AGF-901");

  await page.getByTestId("filter-risk-low").click();
  await expect(count).toHaveText("2 de 4 recebíveis");
  await page.getByTestId("filter-proposal-mine").click();
  await expect(count).toHaveText("1 de 4 recebíveis");
  await expect(page.getByTestId("market-list")).toContainText("AGF-904");
  await expect(page).toHaveURL(/risco=low/);
  await expect(page).toHaveURL(/proposta=mine/);

  // A URL guarda os filtros (dá para compartilhar).
  await page.reload();
  if (info.project.name === "mobile") await page.getByTestId("filter-toggle").click();
  await expect(count).toHaveText("1 de 4 recebíveis");

  await page.getByTestId("filter-clear").click();
  await expect(count).toHaveText("4 de 4 recebíveis");

  await page.getByTestId("filter-term-long").click();
  await expect(page.getByTestId("market-list")).toContainText("AGF-903");
  await page.getByTestId("filter-term-long").click();
  await page.getByTestId("filter-amount-small").click();
  await expect(count).toHaveText("1 de 4 recebíveis");
  await page.getByTestId("filter-amount-small").click();

  // Concorrência = proposta de outro financiador (a única proposta do AGF-904 é minha).
  await page.getByTestId("filter-proposal-competition").click();
  await expect(count).toHaveText("2 de 4 recebíveis");
  await page.getByTestId("filter-proposal-competition").click();

  await page.getByRole("button", { name: "Mais filtros" }).click();
  await page.getByTestId("filter-uf-MT").click();
  await expect(count).toHaveText("2 de 4 recebíveis");

  await page.getByTestId("filter-sort").selectOption("amount");
  await expect(page.getByTestId("market-list").locator("li").first()).toContainText("AGF-903");
  await page.screenshot({ path: "C:/Users/wilgn/AppData/Local/Temp/claude/f8b6cb53723ba7d1/e26e646f-94de-49cc-8799-024be893dbda/scratchpad/shots/filtros-" + info.project.name + ".png", fullPage: true });

  await page.getByTestId("filter-risk-high").click();
  await page.getByTestId("filter-amount-small").click();
  await expect(page.getByTestId("filter-empty")).toBeVisible();
});
