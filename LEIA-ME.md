# One Life · versão final (app)

App web instalável (PWA) para iPhone, iPad e Mac, sincronizado pelo Supabase e hospedado no GitHub Pages: https://cabonatte.github.io/one-life/ Custo R$ 0 nos planos gratuitos.

## Arquivos

| Arquivo | Para quê |
|---|---|
| `index.html` | O app inteiro |
| `config.js` | Endereço e chave pública do Supabase (preencher uma vez) |
| `sw.js` | Faz o app abrir sem internet e se atualizar sozinho |
| `manifest.webmanifest` + `icons/` | Nome e ícone na tela de início |
| `supabase.sql` | Cria a tabela e as regras de segurança no Supabase |
| `vercel.json` | Evita que o navegador segure versões antigas do app |

## Como a sincronização funciona

- Cada parte dos dados (tarefas, metas, projetos, hábitos, sono, treinos…) é uma linha na tabela `onelife_kv`. Fotos de capa ficam em linhas separadas.
- Ao salvar, só as partes alteradas sobem (~1 s depois). Os outros aparelhos recebem um aviso em tempo real e baixam o que mudou. Ao voltar para o app, ele também confere se há novidades.
- Sem internet o app funciona normalmente com os dados do aparelho; as alterações sobem quando a conexão volta.
- Num aparelho novo, depois do login, os dados da nuvem substituem os do aparelho.
- Conflito: se a mesma parte (ex.: tarefas) for alterada em dois aparelhos sem internet, vale a última enviada.
- Segurança: só a conta criada no Supabase entra; as regras do banco (RLS) só deixam cada conta ler as próprias linhas.

## Publicar uma nova versão

```
cd "One Life/app"
git add -A && git commit -m "descrição" && git push
```
O GitHub Pages atualiza em ~1 minuto; os aparelhos pegam a versão nova ao reabrir o app (às vezes na segunda abertura).

## Dados pessoais

Nenhum dado pessoal fica neste código (o repositório é público). Os dados ficam só no Supabase, protegidos pelo login. Os dados iniciais vindos do Notion estão em `One Life/dados-iniciais/` (fora do repositório) e são importados uma vez pelo app.

## Backup

Ajustes › Baixar backup gera um arquivo `.json` com tudo. Ajustes › Restaurar backup volta esse arquivo (e sincroniza para todos os aparelhos).

## IA do Odyssey Planning (opcional)

O botão "✨ Sugerir próximos MVPs com IA" chama a função `odyssey-ai` do Supabase (`supabase/functions/odyssey-ai/index.ts`), que usa o Claude (claude-opus-5-5). Sem a função, o app oferece o caminho manual: copiar o pedido, colar no claude.ai e colar a resposta de volta.

Para ligar:
1. Crie uma chave em platform.claude.com › API Keys (o uso é cobrado por consumo; cada pedido custa poucos centavos).
2. Supabase › Edge Functions › Secrets: adicione `ANTHROPIC_API_KEY` com a chave.
3. Supabase › Edge Functions › Deploy a new function › Via Editor: nome `odyssey-ai`, cole o conteúdo de `index.ts` e clique em Deploy.

## Closet (em teste)

Ajustes › Abrir o Closet (endereço `#closet`). Cada peça tem um ID por categoria que nunca é reutilizado (TOP_001, BOTTOM_001…). A foto original vai sem alteração para o Google Drive. A IA (OpenAI, a mesma família de modelos de imagem do ChatGPT; o Gemini fica como alternativa) prepara a versão de catálogo, que você confere lado a lado com a original antes de salvar. O app então padroniza a imagem: fundo #FFFFFF, 1200×1600 (3:4), peça centralizada sempre na mesma escala.

Pastas criadas pelo app no seu Drive:

```
MEU CLOSET/
  01 - ORIGINALS/      TOP_001_REGATA_CHIFFON_CORAL_ORIGINAL.jpg
  02 - CATALOG/
    TOPS/ BOTTOMS/ THIRD_PIECES/ DRESSES/ SHOES/ ACCESSORIES/
                       TOP_001_REGATA_CHIFFON_CORAL_CATALOG.jpg
  03 - BACKUP/         versões de catálogo substituídas por "Tratar de novo"
```

O app nunca apaga arquivos do Drive. Excluir uma peça no app só tira a peça da lista. A miniatura de cada peça (~10 KB) sincroniza entre os aparelhos. A imagem em alta é baixada do Drive só quando você abre a peça, e depois fica guardada no aparelho.

### Configuração (uma vez)

1. **Banco:** no Supabase, abra SQL Editor, cole o conteúdo de `supabase/closet.sql` e clique em Run.
2. **Chave da OpenAI:** em platform.openai.com › API keys, crie uma chave. Essa conta é separada da assinatura do ChatGPT: é preciso colocar créditos em Billing. Cada foto custa alguns centavos de dólar. Depois, em Supabase › Edge Functions › Secrets, adicione `OPENAI_API_KEY`.
   - Opcional: `OPENAI_IMAGE_MODEL`, que por padrão é `gpt-image-2.6`. Se a sua conta não tiver esse modelo, use, por exemplo, `gpt-image-1.5`.
   - Para usar o Gemini no lugar da OpenAI, adicione `GEMINI_API_KEY` e `IMAGE_PROVIDER=gemini`.
   - Peças que já têm foto tratada (feita no ChatGPT, por exemplo) entram pelo campo "Foto já tratada", sem chamar a IA.
3. **Google Drive:** em console.cloud.google.com:
   - Crie um projeto, por exemplo "One Life".
   - APIs e serviços › Biblioteca: ative a **Google Drive API**.
   - Tela de consentimento OAuth: escolha Externo, preencha nome e e-mail e adicione o escopo `.../auth/drive.file`. Depois clique em **Publicar app** (Em produção). Sem isso, a conexão expira a cada 7 dias. Como o app é só seu, o Google mostra o aviso de "app não verificado"; use Avançado › Continuar.
   - Credenciais › Criar ID do cliente OAuth › Aplicativo da Web. Em URI de redirecionamento autorizado, use `https://jshscwekvqmqmjcyucdf.supabase.co/functions/v1/closet/callback`.
   - Copie o ID do cliente e a chave secreta para os segredos do Supabase `GOOGLE_CLIENT_ID` e `GOOGLE_CLIENT_SECRET`.
4. **Função:** em Supabase › Edge Functions › Deploy a new function › Via Editor, use o nome `closet`, cole o conteúdo de `supabase/functions/closet/index.ts` e clique em Deploy. Depois, nos detalhes da função, **desligue "Enforce JWT verification"**. O retorno do Google chega sem login, e a própria função confere o login nas outras ações.
5. **No app:** Ajustes › Abrir o Closet › **Conectar Drive**.
