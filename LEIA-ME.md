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
