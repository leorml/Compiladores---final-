'use strict';

(function (global) {

  function create(options) {
    const opts = options || {};
    const onError = typeof opts.onError === 'function' ? opts.onError : null;

    const scopes = [new Map()];
    const errors = [];
    const warnings = [];
    let lastErrLine = -1;
    let currentFunction = null;

    function addError(msg, tok) {
      if (onError) {
        onError(msg, tok);
        return;
      }
      const line = tok ? tok.line : 1;
      if (line === lastErrLine) return;
      lastErrLine = line;
      errors.push({
        line: line,
        col: tok ? tok.col : 1,
        lexema: tok ? tok.lexema : '',
        msg: msg,
        isWarning: false
      });
    }

    function addWarning(msg, tok) {
      warnings.push({
        line: tok.line,
        col: tok.col,
        lexema: tok.lexema,
        msg: msg,
        isWarning: true
      });
    }

    function enterScope() {
      scopes.push(new Map());
    }

    function leaveScope() {
      scopes.pop();
    }

    function setCurrentFunction(sym) {
      currentFunction = sym || null;
    }

    function getCurrentFunction() {
      return currentFunction;
    }

    function declareSymbol(t, info) {
      if (!t || !t.lexema) return null;
      const key = t.lexema.toLowerCase();
      const top = scopes[scopes.length - 1];
      if (top.has(key)) {
        addError('Identificador "' + t.lexema + '" já declarado neste escopo', t);
        return null;
      }
      const meta = info || {};
      const entry = {
        name: t.lexema,
        kind: meta.kind || 'var',
        type: meta.type || null,
        elemType: meta.elemType || null,
        params: meta.params || null,
        returnType: meta.returnType || null,
        line: t.line,
        col: t.col
      };
      top.set(key, entry);
      return entry;
    }

    function declareId(t, info) {
      return declareSymbol(t, info);
    }

    function lookupSymbol(t) {
      if (!t || !t.lexema) return null;
      const key = t.lexema.toLowerCase();
      for (let i = scopes.length - 1; i >= 0; i--) {
        if (scopes[i].has(key)) return scopes[i].get(key);
      }
      return null;
    }

    function checkDeclared(t) {
      if (!t || !t.lexema) return null;
      const entry = lookupSymbol(t);
      if (entry) return entry;
      addError('Variável não declarada: "' + t.lexema + '"', t);
      return null;
    }

    function isNumeric(type) {
      return type === 'integer' || type === 'real';
    }

    function isText(type) {
      return type === 'char' || type === 'string';
    }

    function isAssignable(targetType, sourceType) {
      if (!targetType || !sourceType) return true;
      if (targetType === sourceType) return true;
      if (targetType === 'real' && sourceType === 'integer') return true;
      if (targetType === 'string' && sourceType === 'char') return true;
      return false;
    }

    function inferLiteralType(tok) {
      if (!tok) return null;
      switch (tok.token) {
        case 'NUMERO_INTEIRO': return 'integer';
        case 'NUMERO_REAL':    return 'real';
        case 'VERDADEIRO':
        case 'FALSO':          return 'boolean';
        case 'LITERAL':
          return tok.lexema && tok.lexema.length === 3 ? 'char' : 'string';
        default:
          return null;
      }
    }

    function checkAssignmentTarget(tok, sym, isIndexed) {
      if (!sym) return null;

      if (sym.kind === 'const') {
        addError('Não é possível atribuir valor à constante "' + tok.lexema + '"', tok);
        return null;
      }
      if (sym.kind === 'program') {
        addError('Não é possível atribuir valor ao programa "' + tok.lexema + '"', tok);
        return null;
      }
      if (sym.kind === 'procedure') {
        addError('Não é possível atribuir valor ao procedimento "' + tok.lexema + '"', tok);
        return null;
      }
      if (sym.kind === 'function') {
        if (!isIndexed && currentFunction && currentFunction === sym) {
          return sym.returnType || sym.type || null;
        }
        addError('Não é possível atribuir valor à função "' + tok.lexema + '" fora do seu corpo', tok);
        return null;
      }

      if (isIndexed) {
        if (sym.type && sym.type !== 'array') {
          addError('Identificador "' + tok.lexema + '" não é um vetor (array)', tok);
          return null;
        }
        return sym.elemType || null;
      }

      return sym.type || null;
    }

    function checkAssignment(tok, targetType, exprType) {
      if (!targetType || !exprType) return;
      if (!isAssignable(targetType, exprType)) {
        addError(
          'Tipo incompatível na atribuição para "' + tok.lexema + '": esperado ' +
          targetType + ', encontrado ' + exprType,
          tok
        );
      }
    }

    function checkArrayAccess(tok, sym, idxType, idxTok) {
      if (idxType && idxType !== 'integer') {
        addError('Índice de vetor deve ser do tipo integer, encontrado ' + idxType, idxTok || tok);
      }
      if (!sym) return null;
      if (sym.type && sym.type !== 'array') {
        addError('Identificador "' + tok.lexema + '" não é um vetor (array)', tok);
        return null;
      }
      return sym.elemType || null;
    }

    function checkCall(tok, sym, argTypes, inExpression) {
      if (!sym) return null;

      if (inExpression) {
        if (sym.kind === 'procedure') {
          addError('Procedimento "' + tok.lexema + '" não retorna valor para ser usado em expressão', tok);
          return null;
        }
        if (sym.kind !== 'function') {
          addError('"' + tok.lexema + '" não é uma função', tok);
          return null;
        }
      } else {
        if (sym.kind !== 'procedure' && sym.kind !== 'function') {
          addError('"' + tok.lexema + '" não é um procedimento ou função', tok);
          return null;
        }
      }

      if (Array.isArray(sym.params)) {
        if (argTypes.length !== sym.params.length) {
          addError(
            'Número incorreto de argumentos para "' + tok.lexema + '": esperado ' +
            sym.params.length + ', encontrado ' + argTypes.length,
            tok
          );
        } else {
          for (let i = 0; i < sym.params.length; i++) {
            const paramType = sym.params[i].type;
            const argType = argTypes[i];
            if (paramType && argType && !isAssignable(paramType, argType)) {
              addError(
                'Tipo incompatível no argumento ' + (i + 1) + ' de "' + tok.lexema +
                '": esperado ' + paramType + ', encontrado ' + argType,
                tok
              );
              break;
            }
          }
        }
      }

      return sym.kind === 'function' ? (sym.returnType || sym.type || null) : null;
    }

    function checkExprIdent(tok, sym) {
      if (!sym) return null;
      if (sym.kind === 'program') {
        addError('Uso inválido do nome do programa "' + tok.lexema + '" em expressão', tok);
        return null;
      }
      if (sym.kind === 'procedure') {
        addError('Procedimento "' + tok.lexema + '" não pode ser usado em expressão', tok);
        return null;
      }
      if (sym.kind === 'function') {
        if (Array.isArray(sym.params) && sym.params.length > 0) {
          addError('Função "' + tok.lexema + '" requer ' + sym.params.length + ' argumento(s)', tok);
        }
        return sym.returnType || sym.type || null;
      }
      return sym.type || null;
    }

    function checkUnaryOp(opTok, operandType) {
      if (opTok.token === 'NAO') {
        if (operandType && operandType !== 'boolean') {
          addError('Operador "not" exige operando do tipo boolean, encontrado ' + operandType, opTok);
        }
        return 'boolean';
      }
      if (operandType && !isNumeric(operandType)) {
        addError(
          'Operador unário "' + opTok.lexema + '" exige operando numérico, encontrado ' + operandType,
          opTok
        );
        return null;
      }
      return operandType;
    }

    function checkBinaryOp(opTok, leftType, rightType) {
      const tok = opTok.token;

      if (tok === 'OU' || tok === 'E') {
        if (leftType && rightType && (leftType !== 'boolean' || rightType !== 'boolean')) {
          addError(
            'Operador "' + opTok.lexema + '" exige operandos do tipo boolean, encontrado ' +
            leftType + ' e ' + rightType,
            opTok
          );
        } else if ((leftType && leftType !== 'boolean') || (rightType && rightType !== 'boolean')) {
          addError('Operador "' + opTok.lexema + '" exige operandos do tipo boolean', opTok);
        }
        return 'boolean';
      }

      if (
        tok === 'OP_IGUAL' || tok === 'OP_DIFERENTE' ||
        tok === 'OP_MENOR' || tok === 'OP_MENOR_IGUAL' ||
        tok === 'OP_MAIOR' || tok === 'OP_MAIOR_IGUAL'
      ) {
        if (leftType && rightType) {
          const compat =
            (isNumeric(leftType) && isNumeric(rightType)) ||
            (isText(leftType) && isText(rightType)) ||
            leftType === rightType;
          if (!compat) {
            addError(
              'Tipos incompatíveis na comparação "' + opTok.lexema + '": ' +
              leftType + ' e ' + rightType,
              opTok
            );
          }
        }
        return 'boolean';
      }

      if (tok === 'DIV' || tok === 'MOD') {
        if (leftType && rightType && (leftType !== 'integer' || rightType !== 'integer')) {
          addError(
            'Operador "' + opTok.lexema + '" exige operandos do tipo integer, encontrado ' +
            leftType + ' e ' + rightType,
            opTok
          );
        } else if ((leftType && leftType !== 'integer') || (rightType && rightType !== 'integer')) {
          addError('Operador "' + opTok.lexema + '" exige operandos do tipo integer', opTok);
        }
        return 'integer';
      }

      if (tok === 'OP_DIV') {
        if (leftType && rightType && (!isNumeric(leftType) || !isNumeric(rightType))) {
          addError(
            'Operador "/" exige operandos numéricos, encontrado ' + leftType + ' e ' + rightType,
            opTok
          );
        } else if ((leftType && !isNumeric(leftType)) || (rightType && !isNumeric(rightType))) {
          addError('Operador "/" exige operandos numéricos', opTok);
        }
        return 'real';
      }

      if (tok === 'OP_MAIS') {
        if (!leftType || !rightType) return null;
        if (isNumeric(leftType) && isNumeric(rightType)) {
          return (leftType === 'real' || rightType === 'real') ? 'real' : 'integer';
        }
        if (isText(leftType) && isText(rightType)) {
          return 'string';
        }
        addError(
          'Tipos incompatíveis para operador "+": ' + leftType + ' e ' + rightType,
          opTok
        );
        return null;
      }

      if (tok === 'OP_MENOS' || tok === 'OP_MULT') {
        if (!leftType || !rightType) return null;
        if (isNumeric(leftType) && isNumeric(rightType)) {
          return (leftType === 'real' || rightType === 'real') ? 'real' : 'integer';
        }
        addError(
          'Tipos incompatíveis para operador "' + opTok.lexema + '": ' +
          leftType + ' e ' + rightType,
          opTok
        );
        return null;
      }

      return null;
    }

    function checkCondition(condType, kwTok) {
      if (condType && condType !== 'boolean') {
        addError(
          'Condição de "' + kwTok.lexema + '" deve ser do tipo boolean, encontrado ' + condType,
          kwTok
        );
      }
    }

    function checkForLoop(idTok, idSym, startType, endType) {
      if (idSym) {
        if (idSym.kind !== 'var' && idSym.kind !== 'param') {
          addError(
            'Variável de controle do "for" deve ser uma variável, encontrado ' +
            idSym.kind + ' "' + idTok.lexema + '"',
            idTok
          );
        } else if (idSym.type && idSym.type !== 'integer' && idSym.type !== 'char') {
          addError(
            'Variável de controle do "for" deve ser do tipo integer, encontrado ' + idSym.type,
            idTok
          );
        }
      }
      const expected = (idSym && idSym.type) ? idSym.type : 'integer';
      if (startType && !isAssignable(expected, startType)) {
        addError(
          'Tipo incompatível no valor inicial do "for": esperado ' + expected + ', encontrado ' + startType,
          idTok
        );
      }
      if (endType && !isAssignable(expected, endType)) {
        addError(
          'Tipo incompatível no limite final do "for": esperado ' + expected + ', encontrado ' + endType,
          idTok
        );
      }
    }

    function checkStandaloneIdent(t, sym) {
      if (!sym) return false;
      if (sym.kind === 'procedure') {
        if (Array.isArray(sym.params) && sym.params.length > 0) {
          addError('Procedimento "' + t.lexema + '" requer ' + sym.params.length + ' argumento(s)', t);
        }
        return true;
      }
      addWarning('Instrução "' + t.lexema + ';" sem efeito', t);
      return false;
    }

    function warnNoEffect(t, isDeclared) {
      if (isDeclared && t) {
        addWarning('Instrução "' + t.lexema + ';" sem efeito', t);
      }
    }

    return {
      enterScope: enterScope,
      leaveScope: leaveScope,
      setCurrentFunction: setCurrentFunction,
      getCurrentFunction: getCurrentFunction,
      declareSymbol: declareSymbol,
      declareId: declareId,
      lookupSymbol: lookupSymbol,
      checkDeclared: checkDeclared,
      isAssignable: isAssignable,
      inferLiteralType: inferLiteralType,
      checkAssignmentTarget: checkAssignmentTarget,
      checkAssignment: checkAssignment,
      checkArrayAccess: checkArrayAccess,
      checkCall: checkCall,
      checkExprIdent: checkExprIdent,
      checkUnaryOp: checkUnaryOp,
      checkBinaryOp: checkBinaryOp,
      checkCondition: checkCondition,
      checkForLoop: checkForLoop,
      checkStandaloneIdent: checkStandaloneIdent,
      addWarning: addWarning,
      warnNoEffect: warnNoEffect,
      getErrors: function () { return errors; },
      getWarnings: function () { return warnings; }
    };
  }

  global.Semantica = { create: create };
})(typeof window !== 'undefined' ? window : globalThis);
