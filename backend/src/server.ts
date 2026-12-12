import { loadConfig } from "./config.js";
import { buildApp } from "./app.js";
import { createSolanaGateway } from "./chain/solana.js";

const config = loadConfig();
const chain = createSolanaGateway(config.solanaRpcUrl, config.feePayerSecret);
const { app } = await buildApp({
  config,
  chain,
  // Uma gravação no Postgres falhou: o estado em memória não é mais confiável. Encerra para o provedor reiniciar
  // e recarregar do banco (B27).
  onFatal: (err) => {
    app.log.fatal({ err }, "Falha ao gravar no banco. Encerrando para recarregar o estado.");
    process.exit(1);
  },
});

app.log.info(`Ambiente: ${config.appEnv}. Dados: ${config.databaseUrl ? "Postgres" : `arquivo JSON em ${config.dataDir}`}`);

if (!config.feePayerSecret) {
  app.log.warn("SOLANA_FEE_PAYER_SECRET não definida: o registro na Devnet vai falhar. Rode `npm run wallet:new`.");
}

// Encerramento limpo (deploy): para de aceitar requisições e grava o que estiver pendente.
for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.once(signal, () => {
    app.log.info(`${signal} recebido: encerrando.`);
    app.close().finally(() => process.exit(0));
  });
}

await app.listen({ port: config.port, host: "0.0.0.0" });
