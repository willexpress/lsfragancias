# LS Fragâncias: loja, painel e gerador de imagens

Tudo fica num projeto só na Vercel:

- **Loja**: `seusite.vercel.app/` (o que o cliente vê)
- **Painel**: `seusite.vercel.app/admin` (com a senha `ADMIN_PASSWORD`). Tem Visão geral, Pedidos, Clientes, Produtos, Gerador de imagens e Configurações.

## Código e dados ficam separados

- O **banco de dados** guarda só os dados: produtos, preços, estoque, fotos novas, pedidos, clientes e configurações.
- O **código** (estes arquivos) cuida do visual e das funções.
- Atualizar o código não apaga nem muda dados. O código só cria uma tabela quando ela ainda não existe e nunca mexe no que já está gravado.
- O catálogo inicial (52 perfumes) só entra quando você clica em **Importar catálogo inicial** no painel. Esse botão só funciona com o banco vazio.

## Como colocar no ar (no mesmo projeto do gerador)

As variáveis `OPENAI_API_KEY` e `ADMIN_PASSWORD` que você já cadastrou continuam valendo.

### 1. Trocar os arquivos do projeto

- **Se o projeto veio do GitHub:** no repositório, apague os arquivos antigos e suba todos os desta pasta, menos `node_modules`. A Vercel faz o deploy sozinha.
- **Se você usou `npx vercel`:** dentro desta pasta, rode `npx vercel --prod`.

### 2. Ligar o banco de dados (só na primeira vez)

Se o painel já mostra "Banco de dados: ligado" em Visão geral, pule este passo: o banco que você já criou continua valendo. Atualizar os arquivos nunca pede banco novo.


1. Na Vercel, abra o projeto e vá na aba **Storage**.
2. Clique em **Create Database** (ou **Connect Database**) e escolha **Neon** (Postgres).
3. Aceite o plano grátis, escolha a região mais perto (por exemplo São Paulo, se aparecer) e conecte ao projeto.
4. A Vercel cria sozinha a variável `DATABASE_URL`. Não precisa copiar nada.

### 3. Ligar o armazenamento de imagens (Blob)

1. Ainda em **Storage**, clique em **Create** e escolha **Blob**.
2. Em acesso, escolha **Public**, para a loja conseguir mostrar as fotos.
3. Conecte ao projeto. A Vercel cria a variável do Blob sozinha.

### 4. Fazer o Redeploy

Vá em **Deployments → … → Redeploy** e espere ficar **Ready**.

### 5. Primeiro acesso ao painel

1. Abra `seusite.vercel.app/admin` e entre com a senha.
2. Em **Visão geral**, confira se aparecem os 3 itens como **ligado**: banco, imagens e OpenAI.
3. Clique em **Importar catálogo inicial**. Faça isso uma vez só.
4. Em **Configurações**, coloque o **WhatsApp** que recebe os pedidos.

## Como funciona no dia a dia

- **Pedidos:** o cliente monta a sacola e clica em "Finalizar pelo WhatsApp". A loja pede nome, WhatsApp e endereço, grava o pedido com um código (ex.: LS7K2AB9F) e abre o WhatsApp com a mensagem pronta. No painel você muda o status (Novo, Confirmado, Pago, Saiu para entrega, Entregue, Cancelado) e escreve anotações.
- **Preços e estoque:** são conferidos no servidor na hora do pedido. Ninguém consegue comprar com um preço alterado no navegador nem levar um tamanho marcado como "sem estoque".
- **Clientes:** a lista sai dos pedidos, agrupada pelo WhatsApp, com quantos pedidos cada um fez e quanto gastou.
- **Produtos:** você cadastra, edita, oculta, exclui e muda a ordem. Em cada tamanho tem o preço, o seu custo (não aparece na loja; mostra a margem) e "sem estoque".
- **Gerador:** no topo aparece a lista de todos os perfumes, mostrando quais já têm as 7 imagens e quais ainda têm imagens faltando. Clique num perfume e o gerador já usa a foto e o nome do cadastro. Se preferir, arraste uma foto nova para a OpenAI analisar. Depois clique em **Salvar no produto** e as imagens vão direto para a loja. A foto principal sai sem o fundo branco.
- **As 7 imagens:** 1. perfume original · 2. com a caixa · 3. caixa sozinha (sem fundo, é a que aparece dentro da sacola) · 4. aquarela · 5. notas (computador) · 6. notas (celular, montada a partir da 5) · 7. campanha sensorial (foto publicitária quadrada com as 3 notas, arquivo `{perfume}-campanha-sensorial.webp`). Na loja, a campanha aparece na galeria do produto.
- As mudanças aparecem na loja em até 1 minuto (a Vercel guarda a lista por alguns segundos para a loja ficar rápida).

## Testar no seu computador (opcional)

```
npm install
npm run teste
```

Abra http://localhost:3000 (loja) e http://localhost:3000/admin (senha `teste`). Esse modo usa um banco de teste na pasta `.banco-teste`, salva fotos em `public/uploads` e não chama a OpenAI.

## O que o gerador garante

- **Não inventa caixa.** Se a foto não mostrar a caixa original, o gerador busca a foto da caixa: primeiro no site da Franqueados Club (seu distribuidor); se não tiver lá, a OpenAI procura na internet (site da marca primeiro, depois lojas) e confere se é a caixa certa. A foto achada serve só de referência e não é publicada. Se não achar em lugar nenhum, pede para você enviar uma foto da caixa.
- **Não inventa notas.** Se a IA não confirmar as notas oficiais, a aquarela e as notas ficam paradas até você preencher.
- Se a IA tiver menos de 70% de certeza de qual perfume é, ela para e pede para você conferir.
- A chave da OpenAI fica só no servidor. Nenhuma página consegue ver a chave.
