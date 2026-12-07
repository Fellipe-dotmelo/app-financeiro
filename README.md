# App Financeiro

App para lançar meus dados financeiros: **receitas**, **despesas**, **parcelas e dívidas futuras**, com **resumo do mês**.

- Funciona no iPhone como app (PWA, "Adicionar à Tela de Início"), sem App Store e sem pagar a Apple.
- Os dados ficam na **sua própria planilha do Google Sheets**.
- Funciona offline: o que você lançar sem internet é enviado para a planilha depois.
- Hospedado de graça no **GitHub Pages**: https://fellipe-dotmelo.github.io/app-financeiro/

## O que o app faz

| Tela | O que mostra |
|---|---|
| **Mês** | Receitas, despesas e saldo do mês; quanto falta pagar/receber; despesas por categoria; lista de lançamentos. Use ‹ › para trocar de mês. |
| **Futuro** | Total de despesas em aberto, compras parceladas que ainda faltam pagar e quanto você vai pagar em cada mês (inclui atrasadas). |
| **Ajustes** | Conexão com a planilha, sincronizar agora e exportar CSV. |

No botão **+** você lança uma receita ou despesa e escolhe a repetição:

- **Única**: um lançamento só.
- **Parcelada**: divide o valor total em N parcelas mensais (ex.: R$ 1.200 em 12x = 12 × R$ 100).
- **Fixa mensal**: repete o mesmo valor por N meses (ex.: aluguel, assinatura, salário).

Toque no círculo de um lançamento para marcar como **pago/recebido**. Toque no lançamento para editar ou excluir (em séries dá para excluir só um, este e os próximos, ou todos).

---

## Configuração (uma vez só, ~10 minutos)

### 1. Criar a planilha e o "servidor" (Google Apps Script)

1. Acesse https://sheets.new e crie uma planilha (ex.: "Finanças").
2. No menu, clique em **Extensões → Apps Script**.
3. Apague o código que aparece e cole todo o conteúdo do arquivo [`apps-script/Code.gs`](apps-script/Code.gs).
4. Na linha `const TOKEN = 'TROQUE-ESTA-SENHA';`, troque `TROQUE-ESTA-SENHA` por uma senha só sua (ex.: `minhaSenha-2026!`). **Não use a senha do Google.**
5. Clique no ícone de **disquete (Salvar)**.
6. No seletor de função no topo, escolha **`setup`** e clique em **Executar**.
   - Vai aparecer "Autorização necessária" → **Revisar permissões** → escolha sua conta.
   - Se aparecer "O Google não verificou este app", clique em **Avançado → Acessar (não seguro)** e depois **Permitir**. (É normal: o script é seu e só acessa esta planilha.)
   - Volte à planilha: deve ter aparecido a aba **Lancamentos**.
7. Clique em **Implantar → Nova implantação**.
   - Na engrenagem ⚙️ ao lado de "Selecione o tipo", escolha **App da Web**.
   - **Executar como:** Eu.
   - **Quem pode acessar:** Qualquer pessoa. (A senha do passo 4 é o que protege seus dados.)
   - Clique em **Implantar** e copie a **URL do app da Web** (termina em `/exec`).

### 2. Publicar o app no GitHub Pages

O deploy é automático (GitHub Actions) a cada alteração na branch `main`.

1. No GitHub, vá em **Settings → Pages** do repositório.
2. Em **Build and deployment → Source**, escolha **GitHub Actions**.
3. Vá em **Actions**, abra "Publicar no GitHub Pages" e, se ainda não rodou, clique em **Run workflow**.
4. Em 1–2 minutos o app estará em https://fellipe-dotmelo.github.io/app-financeiro/

### 3. Instalar no iPhone

1. Abra o link acima no **Safari**.
2. Toque em **Compartilhar** (quadrado com seta) → **Adicionar à Tela de Início** → **Adicionar**.
3. Abra o app pelo ícone, vá em **Ajustes**, cole a **URL do Apps Script** e a **senha** do passo 1.4 e toque em **Salvar e testar**.

Pronto! O ponto no canto superior direito mostra o status: 🟢 sincronizado, 🟡 alterações pendentes, 🔴 erro.

---

## Dúvidas comuns

**Mudei o código do Apps Script, preciso trocar a URL?**
Não, se você atualizar a implantação existente: **Implantar → Gerenciar implantações → ✏️ editar → Versão: Nova versão → Implantar**. A URL continua a mesma.

**Posso editar direto na planilha?**
Pode editar valores, descrições, datas (formato `AAAA-MM-DD`) e status (`pago`/`pendente`). Não apague nem altere a coluna `id` e não mude a ordem das colunas.

**Esqueci a senha.** Veja no Apps Script (linha `TOKEN`). Se trocar a senha, salve, atualize a implantação (como acima) e coloque a nova senha nos Ajustes do app.

**O app não atualizou depois de uma mudança.** Feche o app totalmente e abra de novo (às vezes duas vezes).

## Estrutura do repositório

```
app/                 # o app (HTML, CSS, JS, ícones, service worker)
apps-script/Code.gs  # backend que roda na sua conta Google
.github/workflows/   # deploy automático no GitHub Pages
```
