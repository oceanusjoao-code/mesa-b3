# Marcos investimentos

Site em que 14 agentes cruzam dados públicos de uma ação da B3. Sem banco de
dados, sem senha e sem chave de API. Não envia ordens.

## Rodar no computador

    python3 servidor.py        # http://localhost:8787

## Publicar na Vercel

Pelo GitHub (recomendado, porque atualiza os balanços sozinho):

1. Crie um repositório **público** no GitHub com o conteúdo desta pasta na raiz.
   No plano grátis, a Vercel recusa commits de robô em repositório privado, e a
   atualização diária pararia. Aqui só há código e dados públicos.
2. Em vercel.com/new, importe o repositório e clique em Deploy. O `vercel.json`
   já traz a configuração.
3. No GitHub, em Actions, abra "Atualizar dados da CVM" e clique em Run workflow
   uma vez para conferir. Depois ele roda sozinho de segunda a sábado, às 6h30.

Direto do computador, sem GitHub: `npx vercel --prod`. Para atualizar os
balanços, rode `python3 motor/atualizar.py` e publique de novo.

O endereço abre para qualquer pessoa que tenha o link. Carteira, alertas e
limites ficam só no navegador de cada um.

## Pastas

- `public/`: a tela. `mesa.js` tem os agentes e a regra do sinal (`cruzar`),
  `empresa.js` a página de cada empresa, `mercado.js` o painel, o screener, o
  comparador e o perfil, `favoritas.js` as favoritas e a busca, e
  `rotas.js` a navegação.
- `api/index.py`: a função da Vercel. As rotas estão em `motor/site_b3.py`.
- `motor/`: contas (`b3.py`), fontes (`dados.py`) e a atualização (`atualizar.py`).
- `motor/historico.py`: a regra de longo prazo. `motor/estudo.py` testa essa regra no
  passado e grava `dados/estudo.json`. Rode de novo só se a regra mudar.
- `motor/mercado.py`: os indicadores da bolsa inteira. `motor/resumos.txt` tem o
  resumo de cada empresa, escrito à mão; quem não está lá usa o texto da CVM.
- `dados/`: o retrato da CVM. Preço e notícias vêm na hora.
