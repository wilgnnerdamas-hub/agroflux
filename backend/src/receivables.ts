// Regras de negócio dos recebíveis: criação, histórico de eventos e resumos.
// Só este módulo muda o estado de um recebível.
import { createHash, randomBytes } from "node:crypto";
import { ApiError, notFound } from "./errors.js";
import type { Store } from "./store.js";
import type {
  Assignment,
  ChainRecord,
  Listing,
  Registry,
  DebtorConfirmation,
  CreateReceivableInput,
  EventType,
  Receivable,
  ReceivableEvent,
  ReceivableList,
  ReceivableSummary,
} from "./types.js";
import { daysBetween } from "./validation.js";
import { makeInvoice } from "./invoice.js";
import { distributorName } from "./distributors.js";
import type { PricingService } from "./pricing/service.js";

export const newId = (prefix: string) => `${prefix}_${randomBytes(8).toString("hex")}`;
export const sha256Hex = (bytes: Buffer | string) => createHash("sha256").update(bytes).digest("hex");
const now = () => new Date().toISOString();

export const EXT: Record<string, string> = { "application/pdf": ".pdf", "image/png": ".png", "image/jpeg": ".jpg" };

export function emptyChain(): ChainRecord {
  return {
    status: "none",
    cluster: "devnet",
    signature: null,
    slot: null,
    blockTime: null,
    explorerUrl: null,
    programId: null,
    memo: null,
    payloadHash: null,
    submittedAt: null,
    confirmedAt: null,
    error: null,
  };
}

// v1.1: blocos iniciais da confirmação do sacado e da cessão.
export function emptyDebtorConfirmation(): DebtorConfirmation {
  return { status: "none", isSimulated: true, requestedAt: null, expiresAt: null, respondedAt: null, chain: null };
}

export function emptyAssignment(): Assignment {
  return {
    status: "none",
    isSimulated: true,
    cluster: "devnet",
    offerId: null,
    tokenMint: null,
    settlementMint: null,
    settlementAsset: "tBRL-DEMO",
    settlementAmount: null,
    distributorWallet: null,
    funderWallet: null,
    escrowProgramId: null,
    mintSignature: null,
    settlementSignature: null,
    explorerUrls: { tokenMint: null, mint: null, settlement: null, documentLock: null },
    submittedAt: null,
    settledAt: null,
    error: null,
    funderId: null,
    funderName: null,
    documentLock: null,
    doubleSpendProof: null,
    platformFeeAmount: null,
    treasuryWallet: null,
  };
}

// v1.2: registradora SIMULADA (§3.11) e publicação (§3.12).
export const REGISTRAR_NAME = "Registradora Demo (simulada)";
export const DISTRIBUTOR_NAME = "Distribuidora Demo";

export function emptyRegistry(): Registry {
  return {
    status: "none",
    isSimulated: true,
    registrarName: REGISTRAR_NAME,
    registryId: null,
    registeredAt: null,
    documentSha256: null,
    creditor: { kind: "distributor", name: DISTRIBUTOR_NAME, wallet: null },
    paymentDomicile: null,
  };
}

export function emptyListing(): Listing {
  return { status: "none", publishedAt: null, terms: null, chain: null };
}

export function makeEvent(
  type: EventType,
  description: string,
  data: Record<string, unknown> = {},
  extra: Partial<Pick<ReceivableEvent, "actor" | "onChain" | "chain" | "occurredAt">> = {},
): ReceivableEvent {
  return { id: newId("evt"), type, occurredAt: now(), actor: "demo_user", description, onChain: false, chain: null, data, ...extra };
}

export interface UploadedDocument {
  filename: string;
  mimeType: string;
  bytes: Buffer;
}

export function createReceivable(
  store: Store,
  input: CreateReceivableInput,
  doc: UploadedDocument,
  clientSha256?: string,
  // v1.4: no produto, a distribuidora vem da sessão (empresa), não da lista demo.
  owner?: { id: Receivable["distributor"]["id"]; name: string },
): Receivable {
  const sha256 = sha256Hex(doc.bytes);
  if (clientSha256 && clientSha256.trim().toLowerCase() !== sha256) {
    throw new ApiError(
      422,
      "HASH_MISMATCH",
      "O hash calculado no navegador não confere com o do servidor. Envie o arquivo de novo.",
      undefined,
      { serverSha256: sha256 },
    );
  }

  // v1.5 (§17.3): com nota, o título é a parcela (chave de acesso + parcela), não o arquivo.
  const invoice = input.invoice ? makeInvoice(input.invoice.accessKey, input.invoice.installment) : null;
  if (invoice) {
    const same = store.all().find((r) => r.invoice?.identifierHash === invoice.identifierHash);
    if (same) {
      throw new ApiError(
        409,
        "DUPLICATE_INSTALLMENT",
        `A parcela ${invoice.installment} desta nota já está registrada como ${same.reference}${same.registry.registryId ? ` (${same.registry.registryId})` : ""}. Um mesmo título não pode ser registrado nem cedido duas vezes.`,
        undefined,
        { reference: same.reference, registryId: same.registry.registryId },
      );
    }
  }

  // v1.2: sem nota, a registradora simulada recusa um documento que já tem registro (unicidade por documento).
  const duplicate = invoice ? undefined : store.all().find((r) => r.documents.some((d) => d.sha256 === sha256));
  if (duplicate) {
    throw new ApiError(
      409,
      "DUPLICATE_DOCUMENT",
      `Este documento já está registrado na registradora (simulada) como ${duplicate.reference}${duplicate.registry.registryId ? ` (${duplicate.registry.registryId})` : ""}. Um mesmo título não pode ser registrado nem cedido duas vezes.`,
      undefined,
      { reference: duplicate.reference, registryId: duplicate.registry.registryId },
    );
  }

  const id = newId("rcv");
  const reference = store.nextReference();
  const registryId = store.nextRegistryId();
  const documentId = newId("doc");
  const createdAt = now();
  const distributor = owner ?? { id: input.distributorId ?? "dst_a", name: distributorName(input.distributorId ?? "dst_a") };
  store.saveUpload(documentId, EXT[doc.mimeType] ?? "", doc.bytes);

  const receivable: Receivable = {
    id,
    reference,
    status: "created",
    isDemo: true,
    distributor,
    debtor: input.debtor,
    product: input.product,
    cropSeason: input.cropSeason,
    amountCents: input.amountCents,
    currency: "BRL",
    issueDate: input.issueDate,
    dueDate: input.dueDate,
    termDays: daysBetween(input.issueDate, input.dueDate),
    documents: [
      {
        id: documentId,
        kind: input.documentKind,
        filename: doc.filename,
        mimeType: doc.mimeType,
        sizeBytes: doc.bytes.length,
        sha256,
        uploadedAt: createdAt,
      },
    ],
    chain: emptyChain(),
    events: [
      makeEvent("receivable_created", `Recebível ${reference} cadastrado`, { reference }, { occurredAt: createdAt }),
      makeEvent("document_attached", "Documento de teste anexado", { documentId, sha256, filename: doc.filename }),
      makeEvent("registry_registered", `Título registrado na registradora (simulada) sob o número ${registryId}`, { registryId }, { actor: "system" }),
    ],
    selectedOfferId: null,
    debtorConfirmation: emptyDebtorConfirmation(),
    assignment: emptyAssignment(),
    registry: {
      ...emptyRegistry(),
      status: "registered",
      registryId,
      registeredAt: createdAt,
      documentSha256: sha256,
      ...(invoice ? { identifierHash: invoice.identifierHash } : {}),
      creditor: { kind: "distributor", name: distributor.name, wallet: null },
    },
    listing: emptyListing(),
    invoice,
    createdAt,
    updatedAt: createdAt,
  };
  store.put(receivable);
  return receivable;
}

export function getReceivable(store: Store, id: string): Receivable {
  const r = store.get(id);
  if (!r) throw notFound();
  return r;
}

const toSummary = (r: Receivable, offerCount = 0, risk: ReceivableSummary["risk"] = null): ReceivableSummary => ({
  id: r.id,
  reference: r.reference,
  status: r.status,
  debtor: r.debtor,
  product: r.product,
  amountCents: r.amountCents,
  currency: r.currency,
  dueDate: r.dueDate,
  chain: { status: r.chain.status },
  selectedOfferId: r.selectedOfferId,
  debtorConfirmation: { status: r.debtorConfirmation.status },
  assignment: { status: r.assignment.status },
  registry: { registryId: r.registry.registryId },
  listing: { status: r.listing.status },
  offerCount,
  distributor: r.distributor,
  risk,
  createdAt: r.createdAt,
});
export { toSummary };

const REGISTERED: Receivable["status"][] = ["registered", "published", "offer_selected", "assignment_pending", "assigned", "assignment_failed"];

export function listReceivables(store: Store, pricing: PricingService | null = null, distributorId?: string): ReceivableList {
  const all = store
    .all()
    .filter((r) => !distributorId || r.distributor.id === distributorId)
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));
  return {
    items: all.slice(0, 100).map((r) => toSummary(r, store.getOffers(r.id)?.length ?? 0, pricing ? pricing.summaryRisk(r) : null)),
    totals: {
      count: all.length,
      amountCents: all.reduce((s, r) => s + r.amountCents, 0),
      registeredCount: all.filter((r) => REGISTERED.includes(r.status)).length,
      pendingCount: all.filter((r) => r.status === "registration_pending").length,
      offerSelectedCount: all.filter((r) => r.status === "offer_selected").length,
      debtorConfirmedCount: all.filter((r) => r.debtorConfirmation.status === "confirmed").length,
      assignedCount: all.filter((r) => r.status === "assigned").length,
      publishedCount: all.filter((r) => r.status === "published").length,
    },
  };
}
