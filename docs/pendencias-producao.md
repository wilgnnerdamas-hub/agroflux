# Pendências para produção

Levantamento de 05/12/2026, depois da call da Darwin. Objetivo: tudo o que falta para a AgroFlux ser **funcional, segura e
disponível para clientes reais**. Novas funcionalidades só depois desta base.

Legenda de esforço: **P** (dias), **M** (1–3 semanas), **G** (mais de 3 semanas).
Dependência externa: **ext** (parceiro, jurídico ou regulador); sem marca, depende só do time.

---

## Fase 1 · Fundação segura (sem depender de terceiros)

### 1.1 Acesso e permissões (bloqueador)

| # | Pendência | Hoje | Esforço |
|---|---|---|---|
| 1 | **Contas e login** para distribuidora, financiador e admin (e-mail + senha forte ou link mágico, 2FA para admin e financiador) | ✅ 12/12: API (B28) e telas (F25: entrar, 2FA, convite, conta, empresas). Falta só a recuperação de senha por e-mail, que depende do provedor de e-mail | M |
| 2 | **Autorização por recurso**: cada distribuidora vê só os seus recebíveis; cada financiador, só as suas propostas e a sua carteira | ✅ 12/12 na API (B28): tabela única de permissões, 404 para recurso de outra empresa | M |
| 3 | **Organizações** (empresa com vários usuários e papéis internos) | ✅ 12/12 na API (B28): empresas no banco, convites, admin da empresa. A demo mantém as listas fixas | M |
| 4 | **`/admin` protegido** (leitura e, principalmente, `PUT /admin/settings`) | ✅ 12/12 (B28): só admin da plataforma, com 2FA e auditoria. Na demo, segue aberto | P |
| 5 | **`/demo/reset` e seed fora de produção** | ✅ 08/12: `APP_ENV`; fora da demo o backend recusa subir com reset ligado (B26) | P |
| 6 | **Link de aceite do produtor** com identidade verificada (código por SMS ou e-mail, registro de IP e horário) | Token no link, sem confirmar quem clicou | M |

### 1.2 Chaves e carteiras (bloqueador)

| # | Pendência | Hoje | Esforço |
|---|---|---|---|
| 7 | **Fim da custódia de chaves dos clientes**: carteira embutida (chave com o usuário, MPC) ou conexão com carteira própria e multisig para fundos | O backend guarda e usa as chaves de todas as distribuidoras e financiadores (`backend/src/config.ts`, `DEMO_*_SECRET`) | G |
| 8 | **Chaves da AgroFlux em cofre** (KMS/HSM) para quem paga as taxas e para a tesouraria; rotação e alerta de saldo | Secret em variável de ambiente no Railway | M |
| 9 | **Tesouraria e autoridade de upgrade do programa em multisig** (Squads) | Tesouraria fixa no programa (`TREASURY`); autoridade de upgrade numa carteira no WSL | P |

### 1.3 Dados e infraestrutura

| # | Pendência | Hoje | Esforço |
|---|---|---|---|
| 10 | **Banco de dados de verdade** (Postgres), com migrações, transações e backup diário testado | 🟡 12/12: Postgres com migrações e gravação transacional (B27). Falta: banco no Railway, backup diário e teste de restauração | M |
| 11 | **Armazenamento de documentos** criptografado, com controle de acesso e retenção | 🟡 12/12: documentos no Postgres (`bytea`, entram no backup). Falta: criptografia, retenção e controle de acesso | P |
| 12 | **Fila de tarefas** para as transações on-chain (repetição, retomada, sem perder trabalho em deploy) | ✅ 13/12 (B29): assinatura gravada antes do envio, retomada depois de reinício sem reenvio duplicado, repetição automática de falha passageira. Falta: o mesmo na cessão (com a pendência 7) | M |
| 13 | **Ambientes separados**: desenvolvimento, homologação (Devnet) e produção (mainnet) | Só produção-demo na Devnet | P |
| 14 | **Observabilidade**: logs estruturados, métricas, alertas (falha de RPC, saldo da carteira, erros de liquidação) e trilha de auditoria de ações de usuário | Logs básicos | M |
| 15 | **Endurecimento da API**: limite de requisições, cabeçalhos de segurança, revisão de CORS e de limites de upload, varredura de dependências | ✅ 08/12: cabeçalhos, limite por IP e auditoria na CI (B26). Falta: migrar `@solana/web3.js` v1 → `@solana/kit` (alertas altos sem correção) | P |
| 16 | **CI** (testes, typecheck, lint e build a cada push) e deploy só com CI verde | ✅ 08/12: GitHub Actions (B26). Falta: deploy só com CI verde (configurar no Railway e na Vercel) | P |

### 1.4 Verificação da nota (o maior ganho antifraude)

| # | Pendência | Hoje | Esforço |
|---|---|---|---|
| 17 | **Cadastro pelo XML da NF-e**: ler, validar assinatura ICP-Brasil e protocolo, preencher os campos sozinho | PDF ou imagem lidos pela IA | M |
| 18 | **Um recebível por parcela** (grupo de cobrança da nota) | Um recebível por documento | M |
| 19 | **Unicidade por chave + parcela** no banco e como semente da trava on-chain (o programa não muda); memo v2 com o hash do identificador | ✅ 13/12 (contrato v1.5 §17, B30): chave da NF-e + parcela única (banco e app), memo v2 e semente da trava. Obrigatória fora da demo | P |
| 20 | **Verificador público por chave + parcela**, além do arquivo | Só por arquivo | P |

Os itens 17 a 20 mudam o contrato da API (`docs/api-contract.md`): precisam de OK da gestão antes.

---

## Fase 2 · Integrações e base jurídica (dependem de terceiros)

### 2.1 Jurídico e regulatório

| # | Pendência | Esforço |
|---|---|---|
| 21 | **Parecer jurídico** sobre o enquadramento: plataforma de tecnologia × instituição de pagamento × correspondente; o token é ou não valor mobiliário; limites de atuar com investidor profissional | G · ext |
| 22 | **Empresa constituída**, contas bancárias, contador e enquadramento tributário (ISS sobre a taxa; IOF na estrutura escolhida) | M · ext |
| 23 | **Contratos**: termos de uso, política de privacidade, contrato de cessão-padrão, termo de coobrigação, mandato da distribuidora para registro, acordo com financiadores | M · ext |
| 24 | **Assinatura eletrônica válida** para aceite, termo e cessão (Lei 14.063/2020) | M · ext |
| 25 | **KYC/KYB e prevenção à lavagem de dinheiro** de distribuidoras e financiadores (Lei 9.613) | M · ext |
| 26 | **LGPD**: base legal, encarregado, relatório de impacto, acordo de tratamento de dados com o provedor de IA (hoje a nota vai para OpenAI ou Anthropic) | M · ext |

### 2.2 Substituir as simulações

| # | Pendência | Hoje | Esforço |
|---|---|---|---|
| 27 | **Registradora oficial** (B3 ou CERC): registro, consulta de ônus e cessões, troca de credor, domicílio de pagamento. Caminho: mandato da distribuidora ou parceiro regulado | Simulada (`REG-DEMO-…`) | G · ext |
| 28 | **Consulta à Sefaz** (situação da nota, cancelamento, manifestação do destinatário, comprovante de entrega) e monitoramento até o vencimento | Não existe | M · ext |
| 29 | **Liquidação em reais**: real tokenizado ou stablecoin via parceiro regulado; ou, numa primeira fase, pagamento por fora com registro on-chain | tBRL de teste emitido pela AgroFlux | G · ext |
| 30 | **Financiadores reais**: cadastro, regras de apetite, propostas reais. Os "financiadores automáticos" viram regras configuradas pelo próprio fundo | Três financiadores simulados com spread calculado por nós | M |
| 31 | **Notificação da cessão ao produtor** (pelo canal do aceite) com novo boleto ou Pix, ou conta vinculada | Não existe | M · ext |
| 32 | **Pagamento no vencimento real**: confirmação da registradora ou do banco, queima automática por delegado permanente ligado a um programa (não a uma chave solta) | Botão que simula o pagamento | M · ext |
| 33 | **Inadimplência**: atraso registrado no passaporte, encargos, aviso à distribuidora, recompra pela coobrigação | Não existe | M |

---

## Fase 3 · Pronto para o piloto

| # | Pendência | Hoje | Esforço |
|---|---|---|---|
| 34 | **Auditoria de segurança externa do programa** e deploy na mainnet com autoridade em multisig | Só Devnet, sem auditoria | M · ext |
| 35 | **Token com compliance** (Token-2022): transferência só para carteira com KYC, delegado permanente para quitação e ordem judicial | Token simples, supply 1 | M |
| 36 | **Risco com dados reais**: retirar o histórico fictício do produtor, treinar com pagamentos do piloto, incluir birôs e SCR (com autorização), risco da distribuidora, janela de colheita por cultura, clima por município | Base sintética (AUC circular) | G · ext |
| 37 | **Preço**: curva de DI futuro em vez do CDI do dia; IOF com as alíquotas vigentes; tabelas de rating calibradas | CDI do dia; IOF anterior a 2025 | P |
| 38 | **Onboarding guiado** de distribuidora e financiador (documentos, conta bancária, KYC) e e-mails transacionais | Não existe | M |
| 39 | **Suporte e operação**: canal de atendimento, manual de incidentes, painel de operação | Painel `/admin` de demo | M |
| 40 | **Textos de produção**: retirar os avisos de "simulado" só onde a integração real existir; revisar avisos legais | Avisos de simulação em todo o fluxo | P |

---

## Critério de "pronto para o primeiro cliente"

1. Ninguém acessa dados de outra empresa, e o admin tem 2FA.
2. A AgroFlux não guarda chaves de clientes.
3. O recebível nasce do XML da NF-e, é único por chave + parcela e foi registrado numa registradora oficial.
4. O dinheiro passa por parceiro regulado; a AgroFlux nunca segura recursos de terceiros.
5. Contratos, assinatura eletrônica, KYC e LGPD aprovados pelo jurídico.
6. Programa auditado na mainnet, com autoridade em multisig.
7. Backup, alertas e plano de incidentes testados.

## Decisões que os fundadores precisam tomar antes

- Modelo de liquidação da primeira fase: real tokenizado desde o início ou pagamento por fora com registro on-chain.
- Parceiro regulado (banco, DTVM ou instituição de pagamento) e registradora (B3 ou CERC).
- Carteira embutida (qual fornecedor) ou custodiante para os fundos.
- Escopo do piloto: quantas distribuidoras, qual fundo, qual safra.
- Valor da captação, prazo e dedicação do time.

## Ordem sugerida

Fase 1 primeiro, porque não depende de ninguém e é pré-requisito de tudo: **1–6 → 10–12 → 7–9 → 17–20 → 13–16**.
Em paralelo, iniciar 21–26 (jurídico), que é o caminho mais longo. As integrações da Fase 2 começam assim que houver
parceiro definido.
