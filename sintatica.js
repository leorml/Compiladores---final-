/**
 * sintatica.js — Analisador Sintático Descendente Recursivo para dialeto Pascal (PascaLex)
 *
 * Responsabilidades:
 *  - Análise sintática dos tokens gerados pelo analisador léxico
 *  - Construção da árvore de derivação (ParseNode)
 *  - Recuperação de erros sintáticos
 *  - Acionamento da análise semântica (Semantica) com propagação de tipos e regras de símbolos
 *
 * @typedef {{ line:number, col:number, lexema:string, msg:string, isWarning:boolean }} ErrInfo
 * @typedef {{ name:string, children:ParseNode[] }} ParseNode
 */
'use strict';

(function (global) {
  function parse(rawTokens) {
    const toks = rawTokens.filter(t => t.token !== 'NOVA_LINHA' && t.token !== 'ERRO');

    const errors = [];
    let pos = 0;
    let lastErrLine = -1;

    const peek = () => pos < toks.length ? toks[pos] : null;
    const at = (type) => { const t = peek(); return t !== null && t.token === type; };
    const atAny = function () {
      const t = peek();
      if (!t) return false;
      for (let i = 0; i < arguments.length; i++) {
        if (t.token === arguments[i]) return true;
      }
      return false;
    };
    const consume = () => pos < toks.length ? toks[pos++] : null;

    function esc(s) {
      return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    }

    function leaf(tok) {
      if (!tok) return null;
      return {
        name: '<span class="tree-token">' + esc(tok.token) + '</span> <span class="tree-lex">\u201c' + esc(tok.lexema) + '\u201d</span>',
        children: []
      };
    }

    function node(name) {
      var ch = [];
      for (var i = 1; i < arguments.length; i++) {
        if (arguments[i] != null) ch.push(arguments[i]);
      }
      return { name: name, children: ch };
    }

    function addError(msg, tok) {
      var t = tok || peek() || (toks.length ? toks[toks.length - 1] : null);
      var line = t ? t.line : 1;
      if (line === lastErrLine) return;
      lastErrLine = line;
      errors.push({
        line: line,
        col: t ? t.col : 1,
        lexema: t ? t.lexema : '',
        msg: msg,
        isWarning: false
      });
    }

    const sem = global.Semantica.create({ onError: addError });

    var readableNames = {
      PONTO_VIRGULA: "';'",
      DOIS_PONTOS:   "':'",
      PONTO:         "'.'",
      OP_ATRIBUICAO: "':='",
      ABRE_PAR:      "'('",
      FECHA_PAR:     "')'",
      ABRE_COL:      "'['",
      FECHA_COL:     "']'",
      BEGIN:         "'begin'",
      END:           "'end'",
      THEN:          "'then'",
      DO:            "'do'",
      UNTIL:         "'until'",
      IDENTIFICADOR: 'um identificador'
    };

    function expectTok(type) {
      if (at(type)) return consume();
      var t = peek();
      var label = readableNames[type] || type;
      var got = t ? ('"' + t.lexema + '"') : 'fim do arquivo';
      addError('Esperado ' + label + ', encontrado ' + got, t);
      return null;
    }

    function synchronize() {
      var limit = 0;
      while (peek() && limit++ < 200) {
        if (atAny('PONTO_VIRGULA', 'END', 'BEGIN', 'IF', 'WHILE', 'REPEAT', 'FOR', 'PROCEDURE', 'FUNCTION')) {
          if (at('PONTO_VIRGULA')) consume();
          return;
        }
        consume();
      }
    }

    // ═══════════════════════════════════════════════════════════════
    //  GRAMÁTICA
    // ═══════════════════════════════════════════════════════════════

    function parsePrograma() {
      var ch = [];
      ch.push(leaf(consume()));
      if (at('IDENTIFICADOR')) {
        var tName = consume();
        sem.declareSymbol(tName, { kind: 'program', type: null });
        ch.push(leaf(tName));
      } else {
        addError('Nome do programa esperado após "program"');
      }

      if (at('PONTO_VIRGULA')) consume();
      else { addError('Esperado ";"'); synchronize(); }

      var decls = parseDeclaracoes();
      if (decls.children.length) ch.push(decls);

      if (!at('BEGIN')) {
        addError('Esperado "begin" após declarações', peek());
        // Avança até encontrar BEGIN ou EOF para tentar analisar o bloco
        while (peek() && !at('BEGIN')) consume();
      }

      if (at('BEGIN')) {
        ch.push(parseBlocoBody());
      }

      if (at('PONTO')) consume();
      else addError('Esperado "." no final do arquivo', peek());

      return node('programa', ch[0], ch[1], ch[2], ch[3], ch[4]);
    }

    function parseDeclaracoes() {
      var ch = [];
      if (at('VAR'))   ch.push(parseDeclVar());
      if (at('CONST')) ch.push(parseDeclConst());
      while (atAny('PROCEDURE', 'FUNCTION')) {
        ch.push(parseDeclProc());
      }
      if (atAny('VAR', 'CONST')) {
        addError('Ordem inválida nas declarações: esperado "var", depois "const", depois "procedure"/"function"', peek());
        while (atAny('VAR', 'CONST', 'PROCEDURE', 'FUNCTION')) {
          if (at('VAR'))        ch.push(parseDeclVar());
          else if (at('CONST')) ch.push(parseDeclConst());
          else                  ch.push(parseDeclProc());
        }
      }
      var r = node('declarações');
      for (var i = 0; i < ch.length; i++) if (ch[i]) r.children.push(ch[i]);
      return r;
    }

    function parseTipo() {
      if (atAny('INTEGER', 'REAL', 'CHAR', 'STRING')) {
        var t = consume();
        return { node: leaf(t), type: t.lexema.toLowerCase(), elemType: null };
      }
      if (at('IDENTIFICADOR') && peek().lexema.toLowerCase() === 'boolean') {
        var tb = consume();
        return { node: leaf(tb), type: 'boolean', elemType: null };
      }
      if (at('VETOR')) {
        var tv = consume();
        var arrLeaf = leaf(tv);
        var elemType = null;
        var elemNode = null;
        if (at('ABRE_COL')) {
          consume();
          while (peek() && !at('FECHA_COL') && !atAny('DE', 'PONTO_VIRGULA', 'BEGIN')) {
            consume();
          }
          expectTok('FECHA_COL');
        }
        if (at('DE')) {
          consume();
          var elemInfo = parseTipo();
          if (elemInfo) {
            elemType = elemInfo.type;
            elemNode = elemInfo.node;
          }
        }
        return {
          node: elemNode ? node('vetor', arrLeaf, elemNode) : arrLeaf,
          type: 'array',
          elemType: elemType
        };
      }
      var bad = peek();
      addError('Tipo válido esperado (integer, real, char, string, array)', bad);
      if (at('IDENTIFICADOR')) {
        return { node: leaf(consume()), type: null, elemType: null };
      }
      return { node: null, type: null, elemType: null };
    }

    function parseDeclVar() {
      var ch = [leaf(consume())];
      while (peek() && !atAny('BEGIN', 'PROCEDURE', 'FUNCTION', 'CONST', 'VAR')) {
        if (!at('IDENTIFICADOR')) {
          addError('Identificador esperado na declaração de variável', peek());
          while (peek() && !at('PONTO_VIRGULA') && !at('IDENTIFICADOR') && !atAny('BEGIN', 'PROCEDURE', 'FUNCTION', 'CONST', 'VAR')) {
            consume();
          }
          if (at('PONTO_VIRGULA')) consume();
          if (!at('IDENTIFICADOR')) continue;
        }

        if (atAny('BEGIN', 'PROCEDURE', 'FUNCTION', 'CONST', 'VAR')) break;

        var t1 = consume();
        var varToks = [t1];
        var ids = [leaf(t1)];
        while (at('VIRGULA')) {
          consume();
          if (at('IDENTIFICADOR')) {
            var t2 = consume();
            varToks.push(t2);
            ids.push(leaf(t2));
          } else { addError('Identificador esperado após ","'); break; }
        }

        if (at('DOIS_PONTOS')) consume();
        else {
          for (var k = 0; k < varToks.length; k++) {
            sem.declareSymbol(varToks[k], { kind: 'var', type: null });
          }
          addError('Esperado ":"', peek());
          synchronize();
          continue;
        }

        var tipoInfo = parseTipo();
        var vType = tipoInfo ? tipoInfo.type : null;
        var vElemType = tipoInfo ? tipoInfo.elemType : null;

        for (var k = 0; k < varToks.length; k++) {
          sem.declareSymbol(varToks[k], { kind: 'var', type: vType, elemType: vElemType });
        }

        if (at('PONTO_VIRGULA')) consume();
        else { addError('Esperado ";"'); synchronize(); }

        var dn = node('declVar');
        for (var i = 0; i < ids.length; i++) dn.children.push(ids[i]);
        if (tipoInfo && tipoInfo.node) dn.children.push(tipoInfo.node);
        ch.push(dn);
      }
      var r = node('declaraçãoVariável');
      for (var i = 0; i < ch.length; i++) if (ch[i]) r.children.push(ch[i]);
      return r;
    }

    function parseDeclConst() {
      var ch = [leaf(consume())];
      while (peek() && !atAny('BEGIN', 'PROCEDURE', 'FUNCTION', 'CONST', 'VAR')) {
        if (!at('IDENTIFICADOR')) {
          addError('Identificador esperado na declaração de constante', peek());
          while (peek() && !at('PONTO_VIRGULA') && !at('IDENTIFICADOR') && !atAny('BEGIN', 'PROCEDURE', 'FUNCTION', 'CONST', 'VAR')) {
            consume();
          }
          if (at('PONTO_VIRGULA')) consume();
          if (!at('IDENTIFICADOR')) continue;
        }

        if (atAny('BEGIN', 'PROCEDURE', 'FUNCTION', 'CONST', 'VAR')) break;

        var t = consume();
        var id = leaf(t);
        var tipoInfo = null;
        if (at('DOIS_PONTOS')) { consume(); if (peek()) tipoInfo = parseTipo(); }

        if (at('OP_IGUAL')) { consume(); }
        else {
          sem.declareSymbol(t, {
            kind: 'const',
            type: tipoInfo ? tipoInfo.type : null,
            elemType: tipoInfo ? tipoInfo.elemType : null
          });
          addError('Esperado "="', peek());
          synchronize();
          continue;
        }

        var valRes = parseExprTyped();
        var explicitType = tipoInfo ? tipoInfo.type : null;
        if (explicitType && valRes.type && !sem.isAssignable(explicitType, valRes.type)) {
          addError(
            'Tipo incompatível na declaração da constante "' + t.lexema + '": esperado ' +
            explicitType + ', encontrado ' + valRes.type,
            t
          );
        }
        sem.declareSymbol(t, {
          kind: 'const',
          type: explicitType || valRes.type || null,
          elemType: tipoInfo ? tipoInfo.elemType : null
        });

        if (at('PONTO_VIRGULA')) consume();
        else { addError('Esperado ";"', peek()); synchronize(); }

        ch.push(node('declConst', id, tipoInfo ? tipoInfo.node : null, valRes.node));
      }
      var r = node('declaraçãoConstante');
      for (var i = 0; i < ch.length; i++) if (ch[i]) r.children.push(ch[i]);
      return r;
    }

    function parseDeclProc() {
      var kw = consume();
      var isFunc = kw.token === 'FUNCTION';
      var ch = [leaf(kw)];
      var procSym = null;

      if (at('IDENTIFICADOR')) {
        var nameTok = consume();
        procSym = sem.declareSymbol(nameTok, {
          kind: isFunc ? 'function' : 'procedure',
          type: null,
          params: [],
          returnType: null
        });
        ch.push(leaf(nameTok));
      } else {
        addError('Nome esperado após "' + kw.lexema + '"');
      }

      var prevFunc = sem.getCurrentFunction();
      sem.enterScope();
      sem.setCurrentFunction(isFunc ? procSym : null);

      expectTok('ABRE_PAR');
      var procParams = [];
      while (!at('FECHA_PAR') && !atAny('BEGIN', 'VAR', 'PROCEDURE', 'FUNCTION') && peek()) {
        if (!at('IDENTIFICADOR')) {
          addError('Identificador esperado na lista de parâmetros', peek());
          while (peek() && !at('PONTO_VIRGULA') && !at('IDENTIFICADOR') && !at('FECHA_PAR') && !atAny('BEGIN', 'VAR')) {
            consume();
          }
          if (at('PONTO_VIRGULA')) consume();
          if (!at('IDENTIFICADOR')) continue;
        }

        var pToks = [consume()];
        ch.push(leaf(pToks[0]));
        while (at('VIRGULA')) {
          consume();
          if (at('IDENTIFICADOR')) {
            var pt2 = consume();
            pToks.push(pt2);
            ch.push(leaf(pt2));
          } else {
            addError('Identificador esperado após ","');
            break;
          }
        }

        var pTipoInfo = null;
        if (at('DOIS_PONTOS')) {
          consume();
          if (peek()) pTipoInfo = parseTipo();
          if (pTipoInfo && pTipoInfo.node) ch.push(pTipoInfo.node);
        } else {
          expectTok('DOIS_PONTOS');
        }

        var pType = pTipoInfo ? pTipoInfo.type : null;
        var pElemType = pTipoInfo ? pTipoInfo.elemType : null;
        for (var pi = 0; pi < pToks.length; pi++) {
          sem.declareSymbol(pToks[pi], { kind: 'param', type: pType, elemType: pElemType });
          procParams.push({ name: pToks[pi].lexema, type: pType });
        }

        expectTok('PONTO_VIRGULA');
      }
      expectTok('FECHA_PAR');
      if (procSym) procSym.params = procParams;

      if (isFunc) {
        expectTok('DOIS_PONTOS');
        if (peek() && !at('PONTO_VIRGULA')) {
          var retInfo = parseTipo();
          if (retInfo && retInfo.node) ch.push(retInfo.node);
          if (procSym) {
            procSym.returnType = retInfo ? retInfo.type : null;
            procSym.type = procSym.returnType;
          }
        }
      } else if (at('DOIS_PONTOS')) {
        addError('Procedimento não possui tipo de retorno', peek());
        consume();
        if (peek() && !at('PONTO_VIRGULA')) parseTipo();
      }

      expectTok('PONTO_VIRGULA');
      if (at('VAR')) ch.push(parseDeclVar());
      if (at('BEGIN')) ch.push(parseBloco());
      else addError('Esperado "begin" no corpo do procedimento/função');

      sem.setCurrentFunction(prevFunc);
      sem.leaveScope();

      var name = isFunc ? 'declaraçãoFunção' : 'declaraçãoProcedimento';
      var r = node(name);
      for (var i = 0; i < ch.length; i++) if (ch[i]) r.children.push(ch[i]);
      return r;
    }

    function parseBlocoBody() {
      var ch = [];
      if (at('BEGIN')) ch.push(leaf(consume()));
      else { addError('Esperado "begin"'); return node('bloco (erro)'); }

      var insts = parseInstrucoes();
      if (insts.children.length) ch.push(insts);

      if (at('END')) ch.push(leaf(consume()));
      else addError('Esperado "end"');

      return node('bloco', ch[0], ch[1], ch[2]);
    }

    function parseBloco() {
      var b = parseBlocoBody();
      expectTok('PONTO_VIRGULA');
      return b;
    }

    function parseInstrucoes() {
      var ch = [];
      var limit = 0;
      while (!atAny('END', 'UNTIL') && peek() && limit++ < 5000) {
        var before = pos;
        var inst = parseInst();
        if (inst) ch.push(inst);
        if (pos === before) {
          // não avançou — token inesperado, pula
          var bad = consume();
          if (bad) addError('Token inesperado "' + bad.lexema + '"', bad);
        }
      }
      var r = node('instruções');
      for (var i = 0; i < ch.length; i++) r.children.push(ch[i]);
      return r;
    }

    // ── instrução ──────────────────────────────────────────────────

    function parseInst() {
      var t = peek();
      if (!t) return null;

      switch (t.token) {
        case 'IDENTIFICADOR': return parseAtribOrCall();
        case 'IF':            return parseIf();
        case 'WHILE':         return parseWhile();
        case 'REPEAT':        return parseRepeat();
        case 'FOR':           return parseFor();
        case 'BEGIN':         return parseBloco();
        case 'BREAK':
        case 'CONTINUE':
          var kw = consume();
          expectTok('PONTO_VIRGULA');
          return node(kw.lexema, leaf(kw));
        case 'WRITELN': case 'WRITE':
        case 'READLN':  case 'READ':
          return parseProcCall();
        default:
          return null; // caller will handle
      }
    }

    // ── atribuição, chamada ou ID standalone ───────────────────────

    function parseAtribOrCall() {
      var id = consume();  // IDENTIFICADOR
      var sym = sem.checkDeclared(id);

      // ID[expr] := expr ;
      if (at('ABRE_COL')) {
        consume();
        var idxTok = peek();
        var idxRes = parseExprTyped();
        expectTok('FECHA_COL');
        if (at('OP_ATRIBUICAO')) {
          consume();
          var targetType = sem.checkAssignmentTarget(id, sym, true);
          if (idxRes.type && idxRes.type !== 'integer') {
            addError('Índice de vetor deve ser do tipo integer, encontrado ' + idxRes.type, idxTok || id);
          }
          var valRes = parseExprTyped();
          if (!valRes.node) {
            addError('Expressão esperada após ":="', peek());
            synchronize();
            return node('atribuição (erro)', leaf(id));
          }
          sem.checkAssignment(id, targetType, valRes.type);
          expectTok('PONTO_VIRGULA');
          return node('atribuição (vetor)', leaf(id), idxRes.node, valRes.node);
        }
        sem.checkArrayAccess(id, sym, idxRes.type, idxTok);
        expectTok('PONTO_VIRGULA');
        return node('acesso vetor', leaf(id), idxRes.node);
      }

      // ID := expr ;
      if (at('OP_ATRIBUICAO')) {
        consume();
        var targetType2 = sem.checkAssignmentTarget(id, sym, false);
        var exprRes = parseExprTyped();
        if (!exprRes.node) {
          addError('Expressão esperada após ":="', peek());
          synchronize();
          return node('atribuição (erro)', leaf(id));
        }
        sem.checkAssignment(id, targetType2, exprRes.type);
        expectTok('PONTO_VIRGULA');
        return node('atribuição', leaf(id), exprRes.node);
      }

      // ID(params) ;
      if (at('ABRE_PAR')) {
        consume();
        var args = [];
        var argTypes = [];
        if (!at('FECHA_PAR') && peek()) {
          var e = parseExprTyped();
          if (e.node) { args.push(e.node); argTypes.push(e.type); }
          while (at('VIRGULA')) {
            consume();
            var e2 = parseExprTyped();
            if (e2.node) { args.push(e2.node); argTypes.push(e2.type); }
          }
        }
        expectTok('FECHA_PAR');
        sem.checkCall(id, sym, argTypes, false);
        expectTok('PONTO_VIRGULA');
        var cn = node('chamadaProcedimento', leaf(id));
        for (var i = 0; i < args.length; i++) cn.children.push(args[i]);
        return cn;
      }

      // ID ;  → chamada sem argumentos se for procedure, senão WARNING
      if (at('PONTO_VIRGULA')) {
        consume();
        var isProcCall = sem.checkStandaloneIdent(id, sym);
        return node(isProcCall ? 'chamadaProcedimento' : 'instrução (sem efeito) \u26A0', leaf(id));
      }

      addError('Token inesperado após "' + id.lexema + '"', peek());
      synchronize();
      return node('instrução (erro)', leaf(id));
    }

    function parseProcCall() {
      var id = consume(); // WRITELN, etc.
      var ch = [leaf(id)];
      if (at('ABRE_PAR')) {
        consume();
        if (!at('FECHA_PAR') && peek()) {
          var e = parseExprTyped();
          if (e.node) ch.push(e.node);
          while (at('VIRGULA')) {
            consume();
            var e2 = parseExprTyped();
            if (e2.node) ch.push(e2.node);
          }
        }
        expectTok('FECHA_PAR');
      }
      expectTok('PONTO_VIRGULA');
      var r = node('chamadaProcedimento');
      for (var i = 0; i < ch.length; i++) r.children.push(ch[i]);
      return r;
    }

    // ── if ─────────────────────────────────────────────────────────

    function parseIf() {
      var kw = consume();
      var ch = [leaf(kw)];  // IF
      var condRes = parseExprTyped();
      if (!condRes.node) addError('Condição esperada após "if"');
      else sem.checkCondition(condRes.type, kw);
      ch.push(condRes.node);
      expectTok('THEN');
      var thenInst = parseInst();
      if (!thenInst) addError('Instrução esperada após "then"');
      ch.push(thenInst);
      if (at('ELSE')) { ch.push(leaf(consume())); var elseInst = parseInst(); ch.push(elseInst); }
      return node('se (if)', ch[0], ch[1], ch[2], ch[3], ch[4]);
    }

    // ── while ──────────────────────────────────────────────────────

    function parseWhile() {
      var kw = consume();
      var ch = [leaf(kw)];  // WHILE
      var condRes = parseExprTyped();
      if (!condRes.node) addError('Condição esperada após "while"');
      else sem.checkCondition(condRes.type, kw);
      ch.push(condRes.node);
      expectTok('DO');
      var body = parseInst();
      if (!body) addError('Instrução esperada após "do"');
      ch.push(body);
      return node('enquanto (while)', ch[0], ch[1], ch[2], ch[3]);
    }

    // ── repeat ─────────────────────────────────────────────────────

    function parseRepeat() {
      var ch = [leaf(consume())];  // REPEAT
      var inst = parseInst();
      if (inst) ch.push(inst);
      else addError('Instrução esperada após "repeat"', peek());

      var untilTok = null;
      if (!at('UNTIL')) {
        expectTok('UNTIL');
        var limit = 0;
        while (!at('UNTIL') && peek() && limit++ < 2000) {
          var before = pos;
          var extra = parseInst();
          if (extra) ch.push(extra);
          if (pos === before) consume();
        }
      }
      if (at('UNTIL')) { untilTok = consume(); ch.push(leaf(untilTok)); }
      var condRes = parseExprTyped();
      if (condRes.node && untilTok) sem.checkCondition(condRes.type, untilTok);
      ch.push(condRes.node);
      expectTok('PONTO_VIRGULA');
      var r = node('repita (repeat-until)');
      for (var i = 0; i < ch.length; i++) if (ch[i]) r.children.push(ch[i]);
      return r;
    }

    // ── for ────────────────────────────────────────────────────────

    function parseFor() {
      var ch = [leaf(consume())];  // FOR
      var idTok = null;
      var idSym = null;
      if (at('IDENTIFICADOR')) {
        idTok = consume();
        idSym = sem.checkDeclared(idTok);
        ch.push(leaf(idTok));
      } else {
        addError('Variável esperada após "for"');
      }

      var startRes = { node: null, type: null };
      if (at('OP_ATRIBUICAO')) { consume(); startRes = parseExprTyped(); ch.push(startRes.node); }
      else addError('Esperado ":=" no for');

      if (atAny('TO', 'DOWNTO')) ch.push(leaf(consume()));
      else addError('Esperado "to" ou "downto"');

      var endRes = parseExprTyped();
      ch.push(endRes.node);

      if (idTok) {
        sem.checkForLoop(idTok, idSym, startRes.type, endRes.type);
      }

      expectTok('DO');
      var body = parseInst();
      if (!body) addError('Instrução esperada após "do"');
      ch.push(body);
      var r = node('para (for)');
      for (var i = 0; i < ch.length; i++) if (ch[i]) r.children.push(ch[i]);
      return r;
    }

    // ═══════════════════════════════════════════════════════════════
    //  EXPRESSÕES (com propagação de tipos)
    // ═══════════════════════════════════════════════════════════════

    function parseExprTyped() { return parseLogical(); }

    function parseLogical() {
      var left = parseCompar();
      while (atAny('OU', 'E')) {
        var op = consume();
        var right = parseCompar();
        if (!right.node) { addError('Expressão esperada após "' + op.lexema + '"', peek()); return left; }
        var resType = sem.checkBinaryOp(op, left.type, right.type);
        left = { node: node('expr lógica', left.node, leaf(op), right.node), type: resType };
      }
      return left;
    }

    function parseCompar() {
      var left = parseAddSub();
      while (atAny('OP_IGUAL', 'OP_DIFERENTE', 'OP_MENOR', 'OP_MENOR_IGUAL', 'OP_MAIOR', 'OP_MAIOR_IGUAL')) {
        var op = consume();
        var right = parseAddSub();
        if (!right.node) { addError('Expressão esperada após "' + op.lexema + '"', peek()); return left; }
        var resType = sem.checkBinaryOp(op, left.type, right.type);
        left = { node: node('comparação', left.node, leaf(op), right.node), type: resType };
      }
      return left;
    }

    function parseAddSub() {
      var left = parseMulDiv();
      while (atAny('OP_MAIS', 'OP_MENOS')) {
        var op = consume();
        var right = parseMulDiv();
        if (!right.node) { addError('Expressão esperada após "' + op.lexema + '"', peek()); return left; }
        var resType = sem.checkBinaryOp(op, left.type, right.type);
        left = { node: node('expressão', left.node, leaf(op), right.node), type: resType };
      }
      return left;
    }

    function parseMulDiv() {
      var left = parseUnary();
      while (atAny('OP_MULT', 'OP_DIV', 'DIV', 'MOD')) {
        var op = consume();
        var right = parseUnary();
        if (!right.node) { addError('Expressão esperada após "' + op.lexema + '"', peek()); return left; }
        var resType = sem.checkBinaryOp(op, left.type, right.type);
        left = { node: node('termo', left.node, leaf(op), right.node), type: resType };
      }
      return left;
    }

    function parseUnary() {
      if (atAny('OP_MENOS', 'OP_MAIS', 'NAO')) {
        var op = consume();
        var f = parseFator();
        if (!f.node) { addError('Expressão esperada após "' + op.lexema + '"', peek()); return { node: null, type: null }; }
        var resType = sem.checkUnaryOp(op, f.type);
        return { node: node('unário', leaf(op), f.node), type: resType };
      }
      return parseFator();
    }

    function parseFator() {
      if (!peek()) return { node: null, type: null };

      // (expr)
      if (at('ABRE_PAR')) {
        consume();
        var e = parseExprTyped();
        expectTok('FECHA_PAR');
        return e.node ? { node: node('(expr)', e.node), type: e.type } : { node: null, type: null };
      }

      // ID, ID[expr], ID(args)
      if (at('IDENTIFICADOR')) {
        var id = consume();
        var sym = sem.checkDeclared(id);
        if (at('ABRE_COL')) {
          consume();
          var idxTok = peek();
          var idx = parseExprTyped();
          expectTok('FECHA_COL');
          var elemType = sem.checkArrayAccess(id, sym, idx.type, idxTok);
          return { node: node('variável indexada', leaf(id), idx.node), type: elemType };
        }
        if (at('ABRE_PAR')) {
          consume();
          var args = [];
          var argTypes = [];
          if (!at('FECHA_PAR') && peek()) {
            var a = parseExprTyped();
            if (a.node) { args.push(a.node); argTypes.push(a.type); }
            while (at('VIRGULA')) {
              consume();
              var a2 = parseExprTyped();
              if (a2.node) { args.push(a2.node); argTypes.push(a2.type); }
            }
          }
          expectTok('FECHA_PAR');
          var retType = sem.checkCall(id, sym, argTypes, true);
          var cn = node('chamadaFunção', leaf(id));
          for (var i = 0; i < args.length; i++) cn.children.push(args[i]);
          return { node: cn, type: retType };
        }
        var idType = sem.checkExprIdent(id, sym);
        return { node: leaf(id), type: idType };
      }

      // Literais
      if (atAny('NUMERO_INTEIRO', 'NUMERO_REAL', 'LITERAL', 'VERDADEIRO', 'FALSO')) {
        var litTok = consume();
        return { node: leaf(litTok), type: sem.inferLiteralType(litTok) };
      }

      // Nada encontrado → não é uma expressão válida
      return { node: null, type: null };
    }

    var tree;
    try {
      if (!toks.length) {
        tree = node('(vazio)');
      } else if (at('PROGRAM')) {
        tree = parsePrograma();
      } else {
        // Fallback: tratar como lista de instruções
        var ch = [];
        var limit = 0;
        while (peek() && limit++ < 10000) {
          var before = pos;
          var inst = parseInst();
          if (inst) ch.push(inst);
          if (pos === before) {
            var bad = consume();
            if (bad) addError('Token inesperado "' + bad.lexema + '"', bad);
          }
        }
        tree = node('instruções');
        for (var i = 0; i < ch.length; i++) tree.children.push(ch[i]);
      }

      // Tokens restantes não consumidos?
      if (peek()) {
        addError('Token inesperado "' + peek().lexema + '" após fim esperado do programa', peek());
      }
    } catch (e) {
      tree = node('Erro de análise: ' + e.message);
    }

    return { tree: tree, errors: errors, warnings: sem.getWarnings() };
  }

  global.Sintatica = { parse: parse };
})(typeof window !== 'undefined' ? window : globalThis);
