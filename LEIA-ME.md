# Gerador de imagens IA · LS Fragâncias

Você sobe **uma foto** do perfume e o gerador cria, com a API da OpenAI:

| # | Arquivo | Formato | Como é feita |
|---|---|---|---|
| 1 | `marca-nome-original.webp` | 1536 × 1152 (4:3) | Edita a sua foto: só o frasco, fundo branco |
| 2 | `marca-nome-caixa.webp` | 1536 × 1152 (4:3) | Frasco à esquerda e caixa à direita, de frente |
| 3 | `marca-nome-aquarela.webp` | 1536 × 1152 (4:3) | Aquarela na bancada de laboratório, com 3 notas |
| 4 | `marca-nome-notas-desktop.webp` | 2304 × 768 (3:1) | Três fotos das notas lado a lado |
| 5 | `marca-nome-notas-mobile.webp` | 768 × 2304 (1:3) | **Sem IA**: a 4 cortada em 3 quadrados e empilhada |

Depois é só clicar em **Baixar todas (.zip)** e mandar o .zip no chat com o Claude. Os recortes e o cadastro na loja são feitos lá.

## O que ele faz sozinho

- Identifica marca, nome, versão e concentração pela foto, e confere na internet (busca da OpenAI).
- Busca as notas oficiais e escolhe 3 (de preferência topo, coração e fundo). Você pode trocar antes de gerar.
- Gera as imagens uma por vez. Se uma falhar, as outras ficam guardadas; o botão **Continuar de onde parou** termina o que faltou.
- Confere cada imagem contra a sua foto (mesmo perfume, frasco sem distorção, nomes certos). É uma ajuda, não uma garantia: olhe sempre antes de usar.
- Guarda o trabalho no navegador: se fechar a página, ao voltar está tudo lá.
- **Refazer** em cada imagem gera só aquela; **Voltar à anterior** desfaz (guarda as 3 últimas).

## O que ele se recusa a fazer

- **Não inventa caixa.** Se a foto não mostrar a caixa original, a imagem 2 só sai se você subir também uma foto da caixa (campo opcional).
- **Não inventa notas.** Se a IA não confirmar as notas oficiais, a aquarela e as notas ficam paradas até você preencher.
- Se a IA tiver menos de 70% de certeza de qual perfume é, ele para e pede para você conferir.
- Ele **não baixa fotos de outras lojas** (Sephora, Época etc.) para usar como base: essas fotos têm dono. A base é sempre a sua foto.

## Como colocar no ar (Vercel, uns 10 minutos)

1. Crie uma conta grátis em vercel.com e uma chave em platform.openai.com (API keys). A conta da OpenAI precisa de saldo.
2. Suba esta pasta para um repositório no GitHub (ou use `npx vercel` dentro da pasta).
3. Na Vercel, **Add New → Project**, escolha o repositório. Não precisa mudar nada de build.
4. Em **Settings → Environment Variables**, cadastre:
   - `OPENAI_API_KEY`: a sua chave da OpenAI
   - `ADMIN_PASSWORD`: uma senha forte para entrar no gerador
   - (opcionais) `OPENAI_IMAGE_MODEL`, `OPENAI_VISION_MODEL`, `OPENAI_IMAGE_QUALITY`, `LIMITE_IMAGENS_HORA`
5. Faça o deploy e abra o endereço que a Vercel mostrar. Entre com a senha.

A chave da OpenAI fica só no servidor; a página nunca a vê.

**Plano da Vercel:** cada imagem pode levar de 30 s a 2 min. O `vercel.json` já pede até 300 s por chamada, o que funciona no plano atual da Vercel com "Fluid compute" (padrão). Se aparecer erro de tempo esgotado, rode no Railway ou Render (abaixo).

### Outra opção: Railway ou Render

Crie um serviço Node apontando para esta pasta, com o comando `npm start`, e as mesmas variáveis de ambiente.

### No seu computador

```
npm install
cp .env.example .env    # e preencha
node --env-file=.env server.js
```
Abra http://localhost:3000.

Para testar a tela sem gastar nada: `npm run teste` (senha `teste`). Nesse modo nada vai para a OpenAI; as "imagens" são cópias da sua foto.

## Modelos

Por padrão: `gpt-image-2.6-sunburst` para as imagens (o da OpenAI para edição fiel) e `gpt-6.3-astra` para identificar e pesquisar. Para trocar, mude as variáveis `OPENAI_IMAGE_MODEL` e `OPENAI_VISION_MODEL`, sem mexer no código.

`OPENAI_IMAGE_QUALITY`: `low`, `medium`, `high` (padrão), `xhigh` ou `max`. Quanto maior, mais caro e mais lento.

## Custos e limites

- Cada perfume completo faz cerca de **9 chamadas**: 1 identificação, 4 imagens e 4 conferências. A tela mostra quantas foram feitas.
- O preço depende do modelo e da qualidade: veja a tabela atual em platform.openai.com/pricing e o gasto real no painel da OpenAI.
- `LIMITE_IMAGENS_HORA` (padrão 40) trava o gerador se alguém disparar chamadas demais.
- O registro de cada geração e de cada erro aparece nos logs do servidor (na Vercel: aba **Logs**).

## Mudar o estilo das imagens

Os textos enviados à IA estão todos em `lib/prompts.js`. Dá para editar ali sem mexer no resto.

## Arquivos

- `public/index.html`: a tela do gerador
- `api/identificar.js`: identifica o perfume e as notas
- `api/imagem.js`: gera uma imagem
- `api/validar.js`: confere uma imagem
- `lib/prompts.js`: os prompts
- `lib/comum.js`: senha, limite, configuração
- `server.js`: servidor para Railway, Render ou o seu computador

## Observação

Este código foi testado no modo de teste (tela, andamento, recusa sem caixa, recusa sem notas, refazer, voltar à anterior, continuar após fechar, .zip e o corte da versão de celular). As chamadas reais à OpenAI só podem ser testadas com a sua chave: na primeira vez, gere um perfume só e confira o resultado antes de usar em lote.
