// v1.5 (§17): chave de acesso da NF-e + parcela — validação, unicidade, memo v2, verificação e trava on-chain.
import { describe, expect, it } from "vitest";
import { buildMemo, canonicalPayload } from "../src/chain/payload.js";
import { accessKeyError, identifierHash, lockHash, normalizeInstallment } from "../src/invoice.js";
import type { Receivable } from "../src/types.js";
import { validateReceivableInput } from "../src/validation.js";
import { fakeChain, form, makeApp, settle, testAccessKey, TEST_SIGNATURE, uniquePdf, validInput } from "./helpers.js";

const create = (app: Awaited<ReturnType<typeof makeApp>>["app"], extra: Record<string, unknown>, file = uniquePdf()) =>
  app.inject({ method: "POST", url: "/api/v1/receivables", payload: form({ ...validInput(), ...extra }, file) });

describe("chave de acesso e parcela", () => {
  it("valida tamanho, modelo 55 e dígito verificador", () => {
    const key = testAccessKey();
    expect(accessKeyError(key)).toBeNull();
    expect(accessKeyError(key.slice(0, 43))).toMatch(/44 dígitos/);
    const wrongDv = key.slice(0, 43) + ((Number(key[43]) + 1) % 10);
    expect(accessKeyError(wrongDv)).toMatch(/inválida/);
    const nfce = key.slice(0, 20) + "65" + key.slice(22);
    expect(accessKeyError(nfce)).toMatch(/modelo 55/);
  });

  it("parcela vira 3 dígitos; fora de 1–999 é recusada", () => {
    expect(normalizeInstallment(1)).toBe("001");
    expect(normalizeInstallment("12")).toBe("012");
    expect(normalizeInstallment("0")).toBeNull();
    expect(normalizeInstallment("1000")).toBeNull();
    expect(normalizeInstallment("abc")).toBeNull();
  });

  it("aceita a chave digitada com espaços e pontos", () => {
    const key = testAccessKey();
    const spaced = key.replace(/(\d{4})/g, "$1 ").trim();
    const r = validateReceivableInput({ ...validInput(), invoice: { accessKey: spaced, installment: "2" } }, "2026-12-13");
    expect(r.ok && r.value.invoice).toEqual({ accessKey: key, installment: "002" });
  });

  it("na demo é opcional; fora da demo, obrigatória", () => {
    expect(validateReceivableInput(validInput(), "2026-12-13").ok).toBe(true);
    const r = validateReceivableInput(validInput(), "2026-12-13", { requireInvoice: true });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(Object.keys(r.fieldErrors)).toEqual(["invoice.accessKey", "invoice.installment"]);
  });
});

describe("cadastro com nota (§17.3)", () => {
  it("mesma chave + parcela não entra duas vezes: DUPLICATE_INSTALLMENT", async () => {
    const { app } = await makeApp();
    const invoice = { accessKey: testAccessKey(), installment: 1 };
    const first = await create(app, { invoice });
    expect(first.statusCode).toBe(201);
    expect(first.json().invoice).toMatchObject({ accessKey: invoice.accessKey, installment: "001", identifierHash: identifierHash(invoice.accessKey, "001") });
    expect(first.json().registry.identifierHash).toBe(first.json().invoice.identifierHash);

    const again = await create(app, { invoice });
    expect(again.statusCode).toBe(409);
    expect(again.json().error).toMatchObject({ code: "DUPLICATE_INSTALLMENT", details: { reference: first.json().reference } });
  });

  it("o mesmo arquivo serve a parcelas diferentes da mesma nota", async () => {
    const { app } = await makeApp();
    const file = uniquePdf();
    const accessKey = testAccessKey();
    expect((await create(app, { invoice: { accessKey, installment: 1 } }, file)).statusCode).toBe(201);
    expect((await create(app, { invoice: { accessKey, installment: 2 } }, file)).statusCode).toBe(201);
  });

  it("sem nota, segue a unicidade por arquivo (v1.2)", async () => {
    const { app } = await makeApp();
    const file = uniquePdf();
    expect((await create(app, {}, file)).statusCode).toBe(201);
    expect((await create(app, {}, file)).json().error.code).toBe("DUPLICATE_DOCUMENT");
  });
});

describe("memo v2, verificação e trava (§17.4–17.5)", () => {
  it("com nota: payload com identifierHash, memo v2 com iid e trava pelo identificador", async () => {
    const { app } = await makeApp();
    const r: Receivable = (await create(app, { invoice: { accessKey: testAccessKey(), installment: 3 } })).json();
    const iid = r.invoice!.identifierHash;
    expect(Object.keys(JSON.parse(canonicalPayload(r)))).toEqual(["amountCents", "cropSeason", "currency", "documentSha256", "dueDate", "id", "identifierHash", "issueDate", "productCategory"]);
    expect(JSON.parse(buildMemo(r))).toMatchObject({ v: 2, iid });
    expect(Object.keys(JSON.parse(buildMemo(r)))).toEqual(["app", "v", "evt", "rid", "doc", "iid", "ph"]);
    expect(lockHash(r)).toBe(iid);
  });

  it("sem nota: memo v1 e trava pelo documento, como antes", async () => {
    const { app } = await makeApp();
    const r: Receivable = (await create(app, {})).json();
    expect(JSON.parse(buildMemo(r)).v).toBe(1);
    expect(canonicalPayload(r)).not.toContain("identifierHash");
    expect(lockHash(r)).toBe(r.documents[0].sha256);
  });

  it("verificação confere a chave + parcela no memo on-chain", async () => {
    let memo = "";
    const chain = fakeChain({
      sendMemo: async (m, opts) => {
        memo = m;
        await opts.onSubmitted?.(TEST_SIGNATURE);
        return { signature: TEST_SIGNATURE, slot: 1, blockTime: null };
      },
      fetchMemo: async () => ({ memo }),
    });
    const { app, registrar } = await makeApp(chain);
    const r: Receivable = (await create(app, { invoice: { accessKey: testAccessKey(), installment: 1 } })).json();
    await app.inject({ method: "POST", url: `/api/v1/receivables/${r.id}/register` });
    await settle(registrar);
    const v = (await app.inject({ method: "GET", url: `/api/v1/receivables/${r.id}/verification` })).json();
    expect(v.checks.find((c: { name: string }) => c.name === "invoice_identifier_matches")).toMatchObject({ passed: true });
  });
});
