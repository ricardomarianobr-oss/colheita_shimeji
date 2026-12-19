# Colheita Shimeji

App (PWA) para registrar lotes de composto e colheitas de Shimeji nos celulares Android do sítio.
Funciona sem internet e sincroniza com a planilha Google "Controle de Produção Shimeji" quando a rede volta.

## O que o app faz

- **Lotes**: código, data de aquisição, fornecedor, observação e, para cada tipo, a quantidade.
  Shimeji: nº de sacos × 8 kg (aba Lotes). Shiitake: nº de blocos × 2 kg e data do choque térmico (aba Shiitake).
  Os pesos de saco e bloco são ajustáveis em Ajustes.
- **Colheita**: lote, tipo, peso em gramas, quem pesou. Data e hora são automáticas (podem ser corrigidas).
- **Resumo**: conversão por lote e tipo (peso colhido ÷ peso do composto), com a meta de 20% e quanto falta; colheita por dia.
- **CSV**: exporta Colheitas e Lotes; importa CSV com os mesmos cabeçalhos da planilha (sem duplicar, pelo `id`).
- **Offline**: tudo fica guardado no celular. A bolinha no topo mostra quantos registros faltam enviar;
  o app tenta sincronizar a cada minuto, quando a rede volta e ao tocar na bolinha.

A planilha é a referência: o app envia o que é novo e recebe tudo de volta, então os três celulares veem os mesmos dados.
Uma colheita já sincronizada só pode ser corrigida ou apagada na planilha.

## Instalação (uma vez só)

### 1. Script da planilha (no computador)
1. Abra a planilha > **Extensões > Apps Script**.
2. Apague o conteúdo de `Código.gs` e cole o arquivo [`apps-script/Codigo.gs`](apps-script/Codigo.gs).
3. Troque as duas senhas no início do script: `CHAVE_ADMIN` (só o Ricardo; cadastra e edita lotes)
   e `CHAVE` (Tomoko e caseiro; registram colheitas e veem o resumo). O script recusa lotes enviados com a senha da equipe.
4. **Implantar > Nova implantação** > engrenagem > **App da Web**.
   Executar como: **Eu**. Quem pode acessar: **Qualquer pessoa**. Clique em Implantar e autorize.
5. Copie a URL que termina em `/exec`.

Para atualizar o script depois (quando o código mudar): cole o novo conteúdo, salve e vá em
**Implantar > Gerenciar implantações > lápis (editar) > Versão: Nova versão > Implantar**. A URL continua a mesma.

### 2. Em cada celular
1. Abra o endereço do app no Chrome.
2. Menu ⋮ > **Adicionar à tela inicial** (ou **Instalar app**).
3. Abra o app > **Ajustes**: cole a URL `/exec`, a senha e escolha quem usa o celular. Toque em **Salvar e sincronizar**.

### Abas da planilha usadas
- `Lotes`: codigo_lote, data_aquisicao, fornecedor, tipo, quantidade, unidade, observacoes
- `Shiitake`: mesmos cabeçalhos de Lotes + data_choque_termico
- `Colheitas`: id, data, hora, codigo_lote, tipo, peso_g, pesado_por, observacoes
- `Listas`: colunas `tipos` e `pessoas` alimentam as listas do app.

Não renomeie os cabeçalhos. Colunas extras no fim podem ser acrescentadas sem problema.
