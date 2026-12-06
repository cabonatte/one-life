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

Ajustes › Abrir o Closet (endereço `#closet`). Cada peça tem um ID por categoria que nunca é reutilizado (TOP_001, BOTTOM_001…). As fotos ficam no armazenamento do Supabase (pasta privada `closet`, que só a sua conta acessa):

```
closet/<sua conta>/
  01_ORIGINALS/          TOP_001_REGATA_CHIFFON_CORAL_ORIGINAL.jpg   (sem alteração)
  02_CATALOG/TOPS/ …     TOP_001_REGATA_CHIFFON_CORAL_CATALOG.jpg    (usada no app)
  03_BACKUP/             versões de catálogo substituídas por "Tratar de novo"
```

- **Peça nova:** a original é guardada sem alteração. A IA (OpenAI) prepara a versão de catálogo, e você confere as duas lado a lado antes de salvar. Se você já tiver a foto tratada, coloque no campo "Foto já tratada": a IA não é chamada.
- **Importar fotos tratadas:** você escolhe várias fotos ou um ZIP (por exemplo, a pasta baixada do Drive). Nomes no padrão `TOP_001_…_CATALOG.jpg` já trazem categoria, número e nome, e `…_ORIGINAL.jpg` é guardada como original da mesma peça.
- **Padrão de todas as imagens:** fundo #FFFFFF, 1200×1600 (3:4), peça centralizada e na mesma escala. A cor predominante é sugerida sem IA.
- **Excluir:** tira a peça do app, mas as fotos continuam guardadas. Baixar catálogo (ZIP) junta os JPGs por categoria.
- **Espaço:** o plano grátis tem 1 GB, o que dá cerca de 600 a 700 peças com original e catálogo. Com originais grandes do iPhone (3 a 4 MB cada), cabem menos.

### Configuração (uma vez)

1. **Armazenamento:** no Supabase, abra SQL Editor, cole `supabase/closet.sql` e clique em Run.
2. **Chave da OpenAI:** em platform.openai.com › API keys, crie uma chave. Essa conta é separada da assinatura do ChatGPT: é preciso colocar créditos em Billing. Cada foto custa alguns centavos de dólar.
   - Depois, em Supabase › Edge Functions › Secrets, adicione `OPENAI_API_KEY`.
   - Opcional: `OPENAI_IMAGE_MODEL`, que por padrão é `gpt-image-2.6` (ex.: `gpt-image-1.5`, se a conta não tiver esse modelo).
   - Para usar o Gemini no lugar, adicione `GEMINI_API_KEY` e `IMAGE_PROVIDER=gemini`.
3. **Função:** em Supabase › Edge Functions › Deploy a new function › Via Editor, use o nome `closet`, cole `supabase/functions/closet/index.ts` e clique em Deploy. Pode deixar "Enforce JWT verification" ligado.

A importação de fotos já tratadas funciona só com o passo 1. Os passos 2 e 3 servem para tratar fotos novas com IA.
