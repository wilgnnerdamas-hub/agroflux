# AgroFlux — Logo oficial (versão D · "Traço")

Folha formada por dois perfis de linhas curvas paralelas, levemente deslocados, com traço irregular, como se fosse desenhado à mão. O contorno externo é contínuo. Para dentro, as linhas ficam mais curtas e se quebram, e o olho completa a folha: é uma folha se formando, como o recebível que ganha forma a cada etapa verificada.

**Esta é a logo padrão da AgroFlux.** Substitui o ícone antigo (broto dentro de um quadrado vazado).

---

## Cores

| Nome  | Hex       | Uso |
|-------|-----------|-----|
| Verde | `#1E6B4A` | símbolo principal, fundo do ícone e do avatar |
| Ink   | `#16201B` | nome "AgroFlux", textos |
| Creme | `#F6F5F0` | fundo claro |
| Menta | `#8FCBA8` | símbolo sobre fundo escuro (`#16201B`) |
| Branco| `#FFFFFF` | símbolo sobre fundo verde |

Tipografia da marca: **Geist** (SemiBold 600 no nome, com tracking −2,5%). No lockup o nome já está convertido em contornos, então não depende da fonte instalada.

## Arquivos

### `svg/` (use sempre que possível)

| Arquivo | O que é | Onde usar |
|---|---|---|
| `agroflux-mark.svg` | só a folha, verde | uso geral sobre fundo claro |
| `agroflux-mark-white.svg` | folha branca | sobre o verde |
| `agroflux-mark-ink.svg` | folha em ink | impressão em uma cor |
| `agroflux-mark-mint.svg` | folha menta | sobre fundo escuro |
| `agroflux-mark-currentColor.svg` | folha com `stroke="currentColor"` | ícone inline que herda a cor do CSS |
| `agroflux-mark-small.svg` | folha simplificada (contorno + 1 linha, traço grosso) | abaixo de 32px |
| `agroflux-mark-animated.svg` | a folha se desenhando de fora para dentro (loop, 7s) | splash, carregamento, abertura de vídeo |
| `agroflux-lockup.svg` | folha + "AgroFlux" | cabeçalho do site e do app, documentos |
| `agroflux-lockup-white.svg` | lockup branco | sobre o verde |
| `agroflux-lockup-dark-bg.svg` | folha menta + nome branco | sobre fundo escuro |
| `agroflux-lockup-ink.svg` | lockup todo em ink | uma cor |
| `agroflux-favicon.svg` | quadrado verde arredondado + folha simplificada | favicon |
| `agroflux-app-icon.svg` | ícone de app: linhas até a borda | PWA, app, atalhos |
| `agroflux-avatar.svg` | quadrado verde, linhas até a borda | redes sociais (o Instagram corta em círculo) |
| `agroflux-avatar-circle.svg` | o mesmo, já recortado em círculo | onde o recorte não é automático |
| `agroflux-avatar-cream.svg` / `-dark.svg` | avatar em creme / escuro | alternativas |
| `agroflux-pattern.svg` | linhas até a borda, fundo transparente | textura de capas, posts, hero |

### `png/`

- `agroflux-avatar-1080.png` (+ `-cream`, `-dark`): foto de perfil do Instagram
- `agroflux-app-icon-1024/512/192/180.png`: ícones de app / PWA / apple-touch-icon
- `agroflux-mark-512.png`, `agroflux-mark-white-512.png`
- `agroflux-lockup-1200.png`, `agroflux-lockup-white-1200.png`
- `agroflux-favicon-16/32/48.png` e `favicon.ico`

### `react/AgroFluxLogo.tsx`

Componente sem dependências (só React). Exemplos:

```tsx
import { AgroFluxLogo, AGROFLUX_COLORS } from "./AgroFluxLogo";

<AgroFluxLogo variant="lockup" size={28} color={AGROFLUX_COLORS.green} />   // cabeçalho
<AgroFluxLogo size={24} />                                                 // ícone que herda currentColor
<AgroFluxLogo variant="small" size={16} color="#1E6B4A" />                 // tamanhos pequenos
<AgroFluxLogo variant="lockup" size={28} color="#fff" textColor="#fff" />  // sobre o verde
```

## Regras de uso

1. **Tamanho mínimo:** a folha completa (`mark`) a partir de **32px**. Abaixo disso use `mark-small` / `variant="small"`, porque as linhas quebradas se juntam.
2. **Linhas até a borda** (app icon, avatar, pattern) só quando a logo preenche um quadro inteiro. No cabeçalho e ao lado do nome, use só a folha.
3. **Respiro:** deixe em volta do lockup um espaço livre de pelo menos metade da altura da folha.
4. **Não faça:** girar a folha (a inclinação de 35° é parte do desenho), trocar as cores fora da tabela, aplicar sombra ou gradiente, preencher a folha, redesenhar ou "limpar" os traços irregulares, ou separar e reordenar o nome.
5. **Contraste:** verde sobre creme ou branco, branco sobre verde, menta sobre ink. Nunca verde sobre ink.

## Para o Claude Code

Ao aplicar a nova marca no projeto:

- Substitua o ícone antigo (SVG de broto `M12 21V11…` dentro de um quadrado com borda verde) por `<AgroFluxLogo variant="lockup" />` ou pelo `agroflux-lockup.svg`.
- Use `favicon.ico` + `agroflux-favicon.svg` como favicon, `agroflux-app-icon-180.png` como `apple-touch-icon` e os de 192/512 no `manifest.json`.
- Não gere novas variações redesenhando os paths: todas as variações devem partir destes arquivos.
