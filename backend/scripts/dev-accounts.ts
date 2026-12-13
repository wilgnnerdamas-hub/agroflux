// Contas de teste do `npm run dev:product` (só desenvolvimento local, banco em memória; valores fictícios).
//   Distribuidora  ana@cerrado.test     Cerrado Insumos Agrícolas   sem 2FA
//   Financiador    bruno@safra.test     Fundo Safra Crédito Agro    com 2FA
//   Financiador    carla@horizonte.test Banco Horizonte             com 2FA (concorrente nas propostas)
//   AgroFlux       ops@agroflux.test    plataforma                  com 2FA
// Todas usam DEV_PASSWORD. O 2FA usa DEV_TOTP_SECRET: adicione no app autenticador ("inserir chave") ou rode `npm run dev:totp`.
export const DEV_PASSWORD = "agroflux-teste-2026";
export const DEV_TOTP_SECRET = "AGROFLUXDEVSEEDTOTPSECRETKEY2345";
