
### 1. Etapa Léxica — `lexer.js` (e suporte visual em `app.js`)
- **Teoria nos PDFs**:
  - `Compiladores - Análise Léxica.pdf` (slides 3–15): o Analisador Léxico (AL) lê os caracteres do programa-fonte, remove espaços em branco e comentários, associa linha/coluna a erros, reconhece lexemas (por expressões regulares e diagramas de transição) e retorna pares `(nome do token, atributo)` ao Analisador Sintático (AS), interagindo com a tabela de símbolos.
  - `Anal. Sintática.pdf` (slides 18–19): separa o *front-end* em módulo léxico (padrões regulares) e sintático (estruturas aninhadas por GLC).
  - `Trab01 - Analisador Léxico.pdf` (itens 1c–1h): define linguagem *case-insensitive*, identificadores de até 15 caracteres (`[A-Za-z][A-Za-z0-9_]*`), remoção de comentários (`//`, `{}`, `(* *)`) e espaços em branco, e detecção de erros léxicos em tempo real com linha e coluna.

- **Blocos responsáveis no código**:
  - **`lexer.js`**:
    - `KEYWORDS` (linhas 19–58): `Map` com as 38 palavras reservadas da linguagem.
    - `PRE_SIMBOLOS` (linhas 61–95): tabela pré-definida com 57 símbolos (palavras reservadas, operadores e pontuação).
    - `analisador(source)` (linhas 115–347): scanner caractere a caractere com `peek()`/`peek2()`, `prox()`, `consume()`, rastreamento de `line`/`col`, remoção de espaços/comentários, emissão de tokens (`IDENTIFICADOR`, `NUMERO_INTEIRO`, `NUMERO_REAL`, `LITERAL`, operadores, pontuação, `NOVA_LINHA`), tratamento de erros léxicos (`ERRO`) e construção de `symbolTable`.
  - **`app.js` (suporte na interface do editor)**:
    - `KEYWORDS_RE`, `HIGHLIGHT_RE` e `syntaxHighlight()` (linhas 21–66): realce visual no editor destacando apenas as palavras-chave da linguagem (e ignorando palavras dentro de comentários e strings para não gerar falso destaque).
    - `handleExplicitCompile()` (linhas 323–351): limpeza textual de comentários (`//`, `{}`, `(* *)`) e linhas/espaços extras no editor ao clicar em **Compilar**.

---

### 2. Etapa Sintática — `sintatica.js`

Relaciona-se diretamente com `Anal. Sintática.pdf` e com a gramática do **Anexo I** de `Trab01 - Analisador Léxico.pdf`:

- **Analisador Sintático Descendente Recursivo Preditivo (`LL(1)`)** (`Anal. Sintática.pdf`, slides 35–46, Fig. 4.13):
  - **Lookahead de 1 token**: `peek()`, `at()`, `atAny()`, `consume()` (linhas 23–33).
  - **Um procedimento por não-terminal** (slide 38):
    - Estrutura e declarações: `parsePrograma()` (linha 112), `parseDeclaracoes()` (linha 145), `parseTipo()` (linha 165), `parseDeclVar()` (linha 208), `parseDeclConst()` (linha 265), `parseDeclProc()` (linha 321), `parseBlocoBody()` / `parseBloco()` (linhas 421–439).
    - Comandos guiados por palavra-chave (slides 5 e 46): `parseInstrucoes()` (linha 441), `parseInst()` (linha 461), `parseIf()` (linha 591 — associa cada `else` ao `then` mais próximo, resolvendo a ambiguidade da Fig. 4.9), `parseWhile()` (linha 608), `parseRepeat()` (linha 624), `parseFor()` (linha 653), `parseProcCall()` (linha 567).
- **Fatoração à Esquerda** (slides 30–34):
  - `parseAtribOrCall()` (linhas 487–565) consome o prefixo comum `IDENTIFICADOR` e decide em seguida entre `ID[expr] := ...`, `ID := ...`, `ID(args);` ou `ID;`.
- **Eliminação de Recursão à Esquerda** (slides 6 e 25–26):
  - A cadeia de expressões `parseExprTyped()` → `parseLogical()` → `parseCompar()` → `parseAddSub()` → `parseMulDiv()` → `parseUnary()` → `parseFator()` (linhas 692–807) substitui `A -> Aα | β` por laços `while`, preservando precedência e associatividade à esquerda sem recursão à esquerda.
- **Construção da Árvore de Derivação**:
  - `leaf(tok)` e `node(name, ...)` (linhas 39–53), seguindo o padrão `Leaf` / `Node` (`Anal. Semantica.pdf`, slides 34–39, Fig. 5.10).
- **Tratamento e Recuperação de Erros Sintáticos** (`Anal. Sintática.pdf`, slides 7–15):
  - `addError(msg, tok)` (linhas 55–67) com deduplicação por linha (`lastErrLine`) para evitar avalanche de erros falsos (slide 11).
  - `expectTok(type)` (linhas 88–95) para mensagens claras de token esperado.
  - `synchronize()` (linhas 97–106) implementando recuperação no **Modo Pânico** (slide 12), descartando tokens até encontrar delimitadores de sincronismo (`;`, `end`, `begin`, `if`, `while`, `repeat`, `for`, `procedure`, `function`).

---

### 3. Etapa Semântica — `semantica.js` e pontos de acoplamento em `sintatica.js`

Relaciona-se com `Anal. Semantica.pdf` e com o slide 17 de `Anal. Sintática.pdf` (regras sensíveis ao contexto que não podem ser descritas por GLC, como declarar identificadores antes do uso e compatibilidade de tipos):

- **Esquema de Tradução (SDT) durante a descida recursiva** (`Anal. Semantica.pdf`, slides 45–47, 62–64; `Anal. Sintática.pdf`, slide 3):
  - Em `sintatica.js` (linha 69), instancia-se `const sem = global.Semantica.create({ onError: addError })`, e as ações semânticas são disparadas da esquerda para a direita conforme as produções são reconhecidas.
- **Blocos em `semantica.js`**:
  - **Escopos e contexto L-atribuído** (linhas 25–72): pilha `scopes` (`enterScope`, `leaveScope`) e controle da função atual (`setCurrentFunction`, `getCurrentFunction`) para validar atribuição de retorno `Func := valor` apenas no corpo da própria função.
  - **Tabela de símbolos com efeito colateral controlado** (linhas 80–132): `declareSymbol()` / `declareId()` (análogo ao `addType` dos slides 29–33, Fig. 5.8, impedindo redeclaração no mesmo escopo) e `lookupSymbol()` / `checkDeclared()` (busca do escopo mais interno até o global).
  - **Inferência e verificação de tipos (atributos sintetizados `{ node, type }` em `parseExprTyped`..`parseFator`)** (linhas 134–473):
    - `inferLiteralType()` e `isAssignable()` (conversões implícitas `integer -> real` e `char -> string`).
    - `checkAssignmentTarget()` e `checkAssignment()` (impedem atribuição a `const`, `program`, `procedure` ou `function` fora do próprio corpo, e validam compatibilidade de tipos).
    - `checkArrayAccess()`, `checkCall()`, `checkExprIdent()` (validam indexação `integer` em vetores, número/tipo de argumentos e impedem uso de `procedure`/`program` como valor em expressão).
    - `checkUnaryOp()` e `checkBinaryOp()` (validam operadores lógicos, relacionais, `+`, `-`, `*`, `/`, `div`, `mod`, `not`).
    - `checkCondition()` e `checkForLoop()` (exigem condição `boolean` em `if`/`while`/`repeat` e tipos válidos/compatíveis no `for`).
  - **Avisos semânticos** (linhas 48–56 e 479–495): `checkStandaloneIdent()` / `warnNoEffect()` para instruções `ID;` sem efeito (diferenciando chamadas válidas a `procedure` sem parâmetros).
- **Pontos de acoplamento em `sintatica.js`**:
  - Declarações e escopos: `parsePrograma` (linha 117), `parseDeclVar` (linhas 229, 241), `parseDeclConst` (linhas 278–301), `parseDeclProc` (linhas 328–413).
  - Verificações em comandos e expressões: `parseAtribOrCall` (linhas 487–561), `parseIf` (linha 594), `parseWhile` (linha 611), `parseRepeat` (linha 640), `parseFor` (linhas 660–680) e `parseLogical`..`parseFator` (linhas 694–804).


## Parte 2 — Relação do `lexer.js` com o Conteúdo dos PDFs

1. **Implementação manual e Diagramas de Transição** (`Compiladores - Análise Léxica.pdf`, slides 2 e 22–24):
   - Em vez de geradores automáticos como Lex/Flex, `analisador(source)` (linhas 115–347) implementa um scanner caractere a caractere com *lookahead* (`peek`, `peek2`), reproduzindo diretamente os diagramas de transição do livro:
     - **Operadores compostos/relacionais (Fig. 3.13)**: testa `:=`, `<>`, `<=`, `>=` antes dos operadores de 1 caractere (`:`, `<`, `>`, `=`, linhas 271–315).
     - **Identificadores e palavras reservadas (Fig. 3.14)**: casa `[A-Za-z][A-Za-z0-9_]*` (linhas 208–234), impõe o limite de 15 caracteres (`Trab01`, item 1d) e consulta `KEYWORDS` (`Map` *case-insensitive*, linhas 19–58), equivalente ao par `getToken()` / `installID()`.
     - **Números sem sinal (Fig. 3.16)**: reconhece `NUMERO_INTEIRO` e `NUMERO_REAL` verificando `.` seguido de dígito (linhas 237–248), alinhado à regra `NUM -> digitos | digitos.digitos` do Anexo I (sem notação científica `E`).
     - **Literais string (`Trab01`, Anexo I)**: delimitados por `'...'` na mesma linha (linhas 251–268).

2. **Limpeza da entrada e rastreamento de linha/coluna** (`Compiladores - Análise Léxica.pdf`, slides 5–6; `Anal. Sintática.pdf`, slides 18–19):
   - Ignora espaços/tabulações (linhas 164–167) e comentários `//`, `{}`, `(* *)` (linhas 170–205), mantendo `line` e `lineStart` atualizados para associar `line` e `col` exatos a cada token e erro — simplificando o analisador sintático, que recebe apenas os tokens relevantes (`sintatica.js`, linha 17).

3. **Classes de tokens, atributos e interação com o *front-end*** (`Compiladores - Análise Léxica.pdf`, slides 3–4 e 7–12; `Anal. Semantica.pdf`, slide 8):
   - Emite tokens das 5 classes teóricas (palavras-chave, operadores, `IDENTIFICADOR`, literais/números e pontuação) no formato `{ id, line, col, token, lexema }`, cujos campos atuam como **atributos sintetizados dos terminais** para `sintatica.js` e `semantica.js`.
   - Diferente do `getNextToken()` sob demanda da Fig. 3.1, `analisador()` gera a lista completa de tokens em lote para `app.js` (linhas 99–100) repassar ao sintático.
   - Monta `PRE_SIMBOLOS` (57 símbolos pré-definidos, linhas 61–95) e `symbolTable` (linhas 330–346), embora a interface atual em `app.js` (linha 106) exiba na tabela apenas `lexResult.tokens`.

4. **Recuperação de erros no Modo Pânico** (`Compiladores - Análise Léxica.pdf`, slides 13–15; `Trab01`, itens 1h e 1j):
   - Ao encontrar caractere inválido (linhas 318–326), identificador > 15 caracteres (linhas 217–225), string não fechada (linhas 261–264) ou comentário aberto sem fechamento (linhas 184–187, 200–203), o scanner emite um token `ERRO` em `errors` e avança o ponteiro para continuar reconhecendo os próximos tokens da entrada.
