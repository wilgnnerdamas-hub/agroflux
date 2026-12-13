import { expect, test } from "@playwright/test";

// F28: véu com a folha da marca enquanto a tela busca os dados; some ao terminar e não pisca em telas rápidas.
test("véu com a folha durante o carregamento", async ({ page }) => {
  await page.route("**/api/v1/**", async (route) => {
    await new Promise((r) => setTimeout(r, 2500));
    await route.continue();
  });
  await page.goto("/distribuidor");
  const loader = page.getByTestId("page-loader");
  await expect(loader).toBeVisible();
  await expect(loader).toContainText("Carregando");
  await expect(loader).toBeHidden({ timeout: 15000 });
});

test("tela rápida não pisca", async ({ page }) => {
  await page.goto("/distribuidor");
  await page.waitForLoadState("networkidle");
  await expect(page.getByTestId("page-loader")).toBeHidden();
});
