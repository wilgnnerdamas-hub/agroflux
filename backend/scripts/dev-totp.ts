// Código do 2FA das contas de teste do `npm run dev:product` (chave fixa, só local).
import { totpCode, totpStep } from "../src/auth/crypto.js";
import { DEV_TOTP_SECRET } from "./dev-accounts.js";

const now = Date.now();
const left = 30 - Math.floor(now / 1000) % 30;
console.log(`Código: ${totpCode(DEV_TOTP_SECRET, totpStep(now))}  (vale mais ${left}s)`);
