/* ════════════════════════════════════════════════════════
   TradeIt — interpréteur Pine : parseur (source → AST)
   ============================================================
   Sous-ensemble Pine 6 des indicateurs (celui de MOGALEF + les
   scripts classiques) :
     - //@version / indicator() / import
     - input.{int,float,bool,string,time,source,color} (args nommés)
     - arithmétique / comparaison / logique (and,or,not) / ternaire
     - affectation =  et :=,  var [type] name = init,
       [type] name = expr (locale)
     - if / else (blocs par INDENTATION)
     - référence historique x[n]
     - fonctions utilisateur multi-lignes  f(type p, …) =>
     - appels : ta.* / math.* / lib.* / fonctions locales
   L'AST est consommé par pine-engine.js (évaluateur).
   ════════════════════════════════════════════════════════ */
(function () {
  "use strict";

  // ── mots-clés (tout le reste est un identifiant) ────────────
  var KEYWORDS = { if: 1, else: 1, def: 1, var: 1, true: 1,
                   false: 1, and: 1, or: 1, not: 1, import: 1 };
  var OPS2 = ["==", "!=", "<=", ">=", "=>", ":=", "+=", "-=", "*=", "/="];
  var OPS1 = ["=", "+", "-", "*", "/", "%", "<", ">",
              "(", ")", "[", "]", ",", ".", ":", "?"];

  // Retire un commentaire « // » (hors chaînes '…' ou "…") d'une ligne.
  function stripComment(line) {
    var inStr = "", esc = false;
    for (var i = 0; i < line.length; i++) {
      var c = line[i];
      if (inStr) {
        if (esc) esc = false;
        else if (c === "\\") esc = true;
        else if (c === inStr) inStr = "";
      } else if (c === '"' || c === "'") {
        inStr = c;
      } else if (c === "/" && line[i + 1] === "/") {
        return line.slice(0, i);
      }
    }
    return line;
  }

  // Variation de la profondeur de parenthèse (hors chaînes).
  function parenDelta(line) {
    var d = 0, inStr = "", esc = false;
    for (var i = 0; i < line.length; i++) {
      var c = line[i];
      if (inStr) {
        if (esc) esc = false;
        else if (c === "\\") esc = true;
        else if (c === inStr) inStr = "";
        continue;
      }
      if (c === '"' || c === "'") inStr = c;
      else if (c === "(") d++;
      else if (c === ")") d--;
    }
    return d;
  }

  // Une ligne « continue » l'énoncé précédent si elle se termine par un
  // opérateur de continuation (sauf les têtes de bloc / de fonction).
  function endsWithContinuation(line) {
    var t = line.trimEnd();
    if (t.length === 0) return false;
    if (t.endsWith("=>")) return false;                 // tête de fonction
    if (/^(if|for|switch|else)\b/.test(t)) return false; // tête de bloc
    var last = t[t.length - 1];
    if ("+-*/%,.?:=".indexOf(last) >= 0) return true;
    if (/(==|!=|<=|>=)$/.test(t)) return true;
    if (/(^|\s)(and|or|not)$/.test(t)) return true;
    return false;
  }

  // Groupe les lignes physiques en énoncés logiques {indent, text}.
  // Un énoncé continue tant que la parenthèse est ouverte ou que la ligne
  // précédente se termine par un opérateur de continuation ; sa profondeur
  // d'indentation = celle de sa PREMIÈRE ligne (les lignes de continuation
  // sont fusionnées, leur indentation est ignorée).
  function toLogicalLines(source) {
    var phys = String(source).replace(/\r\n?/g, "\n").split("\n");
    var out = [], buf = [], depth = 0, baseIndent = null;
    function flush() {
      if (!buf.length) return;
      out.push({ indent: baseIndent, text: buf.join(" ") });
      buf = []; depth = 0; baseIndent = null;
    }
    for (var li = 0; li < phys.length; li++) {
      var line = stripComment(phys[li]).replace(/\s+$/, "");
      if (line.trim() === "") continue;                 // ligne vide : ignorée
      var indent = line.length - line.trimStart().length;
      if (baseIndent === null) baseIndent = indent;
      buf.push(line.trim());
      depth += parenDelta(line);
      if (depth <= 0 && !endsWithContinuation(line)) flush();
    }
    flush();
    return out;
  }

  // ── tokenisation d'un énoncé logique ─────────────────────────
  function tokenizeText(text) {
    var toks = [], i = 0;
    while (i < text.length) {
      var c = text[i];
      if (c === " " || c === "\t") { i++; continue; }
      if (c === "#") {                                    // couleur #rrggbb
        var j = i + 1, hex = "";
        while (j < text.length && /[0-9a-fA-F]/.test(text[j])) { hex += text[j]; j++; }
        toks.push({ t: "HEX", v: "#" + hex }); i = j; continue;
      }
      if (c === '"' || c === "'") {                       // chaîne '…' ou "…"
        var quote = c;
        j = i + 1; var s = "";
        while (j < text.length) {
          if (text[j] === "\\") { s += text[j + 1]; j += 2; continue; }
          if (text[j] === quote) break;
          s += text[j]; j++;
        }
        toks.push({ t: "STRING", v: s }); i = j + 1; continue;
      }
      if (/[0-9]/.test(c) || (c === "." && /[0-9]/.test(text[i + 1] || ""))) {
        j = i; var num = "";
        while (j < text.length && /[0-9.]/.test(text[j])) { num += text[j]; j++; }
        toks.push({ t: "NUMBER", v: parseFloat(num) }); i = j; continue;
      }
      if (/[A-Za-z_]/.test(c)) {
        j = i; var id = "";
        while (j < text.length && /[A-Za-z0-9_]/.test(text[j])) { id += text[j]; j++; }
        toks.push({ t: KEYWORDS[id] ? "KEYWORD" : "IDENT", v: id }); i = j; continue;
      }
      var two = text.substr(i, 2);
      if (OPS2.indexOf(two) >= 0) { toks.push({ t: "OP", v: two }); i += 2; continue; }
      if (OPS1.indexOf(c) >= 0) { toks.push({ t: "OP", v: c }); i++; continue; }
      throw new Error("Pine : caractère inattendu « " + c + " » (« " + text + " »)");
    }
    return toks;
  }

  // ── parseur d'expressions (descente récursive) ───────────────
  function P(toks) { return { toks: toks, i: 0 }; }
  function peek(p) { return p.toks[p.i] || null; }
  function next(p) { return p.toks[p.i++]; }
  function isTok(p, t, v) { var k = peek(p); return !!(k && k.t === t && (v === undefined || k.v === v)); }
  function expect(p, t, v) {
    var k = next(p);
    if (!k || k.t !== t || (v !== undefined && k.v !== v))
      throw new Error("Pine : « " + (v || t) + " » attendu (trouvé « " + (k ? k.v : "fin") + " »)");
    return k;
  }

  function parseExpr(p) { return parseTern(p); }
  function parseTern(p) {
    var c = parseOr(p);
    if (isTok(p, "OP", "?")) {
      next(p); var a = parseExpr(p); expect(p, "OP", ":"); var b = parseExpr(p);
      return { type: "tern", c: c, a: a, b: b };
    }
    return c;
  }
  function parseOr(p) {
    var a = parseAnd(p);
    while (isTok(p, "KEYWORD", "or")) { next(p); var b = parseAnd(p); a = { type: "bin", op: "or", a: a, b: b }; }
    return a;
  }
  function parseAnd(p) {
    var a = parseNot(p);
    while (isTok(p, "KEYWORD", "and")) { next(p); var b = parseNot(p); a = { type: "bin", op: "and", a: a, b: b }; }
    return a;
  }
  function parseNot(p) {
    if (isTok(p, "KEYWORD", "not")) { next(p); return { type: "un", op: "not", a: parseNot(p) }; }
    return parseCmp(p);
  }
  function parseCmp(p) {
    var a = parseAdd(p);
    var k = peek(p);
    if (k && k.t === "OP" && ["<", ">", "<=", ">=", "==", "!="].indexOf(k.v) >= 0) {
      next(p); var b = parseAdd(p); return { type: "bin", op: k.v, a: a, b: b };
    }
    return a;
  }
  function parseAdd(p) {
    var a = parseMul(p);
    while (true) { var k = peek(p); if (k && k.t === "OP" && (k.v === "+" || k.v === "-")) { next(p); a = { type: "bin", op: k.v, a: a, b: parseMul(p) }; } else break; }
    return a;
  }
  function parseMul(p) {
    var a = parseUnary(p);
    while (true) { var k = peek(p); if (k && k.t === "OP" && (k.v === "*" || k.v === "/" || k.v === "%")) { next(p); a = { type: "bin", op: k.v, a: a, b: parseUnary(p) }; } else break; }
    return a;
  }
  function parseUnary(p) {
    if (isTok(p, "OP", "-")) { next(p); return { type: "un", op: "-", a: parseUnary(p) }; }
    return parsePostfix(p);
  }
  function parsePostfix(p) {
    var a = parsePrimary(p);
    while (isTok(p, "OP", "[")) {
      next(p); var off = parseExpr(p); expect(p, "OP", "]");
      a = { type: "index", base: a, offset: off };
    }
    return a;
  }
  function parseArgs(p) {
    var pos = [], named = {};
    if (isTok(p, "OP", ")")) { next(p); return { pos: pos, named: named }; }
    while (true) {
      if (isTok(p, "IDENT") && p.toks[p.i + 1] && p.toks[p.i + 1].t === "OP" && p.toks[p.i + 1].v === "=") {
        var nm = next(p).v; next(p); var val = parseExpr(p); named[nm] = val;
      } else {
        pos.push(parseExpr(p));
      }
      if (isTok(p, "OP", ",")) { next(p); continue; }
      break;
    }
    return { pos: pos, named: named };
  }
  function parsePrimary(p) {
    var k = peek(p);
    if (!k) throw new Error("Pine : expression inattendue en fin de ligne");
    if (k.t === "NUMBER") { next(p); return { type: "num", v: k.v }; }
    if (k.t === "STRING") { next(p); return { type: "str", v: k.v }; }
    if (k.t === "HEX") { next(p); return { type: "hex", v: k.v }; }
    if (k.t === "KEYWORD" && (k.v === "true" || k.v === "false")) { next(p); return { type: "bool", v: k.v === "true" }; }
    if (k.t === "OP" && k.v === "(") {
      next(p); var e = parseExpr(p); expect(p, "OP", ")"); return e;
    }
    if (k.t === "OP" && k.v === "[") {                 // littéral de tableau (options d'input…)
      next(p); var items = [];
      if (!isTok(p, "OP", "]")) {
        while (true) {
          items.push(parseExpr(p));
          if (isTok(p, "OP", ",")) { next(p); continue; }
          break;
        }
      }
      expect(p, "OP", "]");
      return { type: "array", items: items };
    }
    if (k.t === "IDENT") {
      next(p); var path = [k.v];
      while (isTok(p, "OP", ".") && p.toks[p.i + 1] && p.toks[p.i + 1].t === "IDENT") {
        next(p); path.push(next(p).v);
      }
      if (isTok(p, "OP", "(")) {
        next(p); var args = parseArgs(p); expect(p, "OP", ")");
        return { type: "call", path: path, pos: args.pos, named: args.named };
      }
      if (path.length > 1) return { type: "member", path: path };
      if (path[0] === "na") return { type: "na" };
      return { type: "ident", name: path[0] };
    }
    throw new Error("Pine : jeton inattendu « " + k.v + " »");
  }

  // ── parseur d'énoncés (sensible à l'indentation) ─────────────
  var FUNCHEAD = /^\s*(?:method\s+|def\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*\(([^()]*)\)\s*=>\s*$/;
  var INLINEFUNC = /^\s*(?:method\s+|def\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*\(([^()]*)\)\s*=>\s*(.+)$/;

  function isFuncDefHeader(t) {
    return FUNCHEAD.test(t);
  }
  function isInlineFunc(t) {
    return !FUNCHEAD.test(t) && INLINEFUNC.test(t);
  }
  function parseParams(list) {
    var params = [];
    if (list.trim() === "") return params;
    list.split(",").forEach(function (part) {
      var w = part.trim().split(/\s+/);
      params.push(w[w.length - 1]);   // dernier identifiant = nom du paramètre
    });
    return params;
  }
  function parseInlineFunc(t) {
    var m = INLINEFUNC.exec(t.trim());
    var body = parseExpr(P(tokenizeText(m[3])));
    return { type: "funcDef", name: m[1], params: parseParams(m[2]),
             body: [{ type: "bare", expr: body }] };
  }

  function parseVarDecl(p) {
    // var [type] name = init  — le type peut être absent ou qualifié
    // (var array<float> vol = … est géré comme une déclaration simple).
    var ptype = null, name, pos;
    if (p.toks[1] && p.toks[1].t === "IDENT" && p.toks[2] && p.toks[2].t === "IDENT" &&
        p.toks[3] && p.toks[3].t === "OP" && p.toks[3].v === "=") {
      ptype = p.toks[1].v; name = p.toks[2].v; pos = 4;
    } else { name = p.toks[1] ? p.toks[1].v : "?"; pos = 3; }
    p.i = pos;                                  // correction : avancer avant parseExpr
    var init = parseExpr(p);
    return { type: "varDecl", ptype: ptype, name: name, init: init };
  }

  function parseFuncDef(stmts, i) {
    var t = stmts[i].text.trim();
    var m = FUNCHEAD.exec(t);
    var name = m[1];
    var params = parseParams(m[2]);
    var body = parseBlock(stmts, i + 1, stmts[i].indent);
    return [{ type: "funcDef", name: name, params: params, body: body.list }, body.next];
  }

  function parseIf(stmts, i) {
    var t = stmts[i].text.trim();
    var cond = parseExpr(P(tokenizeText(t.replace(/^if\s*/, ""))));
    var then = parseBlock(stmts, i + 1, stmts[i].indent);
    var els = null;
    if (then.next < stmts.length && stmts[then.next].indent === stmts[i].indent &&
        stmts[then.next].text.trim() === "else") {
      els = parseBlock(stmts, then.next + 1, stmts[i].indent);
    }
    return [{ type: "if", cond: cond, then: then.list, els: els ? els.list : null }, els ? els.next : then.next];
  }

  function parseSwitch(stmts, i) {
    var t = stmts[i].text.trim();
    var expr = parseExpr(P(tokenizeText(t.replace(/^switch\s*/, ""))));
    var cases = [], j = i + 1;
    while (j < stmts.length && stmts[j].indent > stmts[i].indent) {
      var ct = stmts[j].text.trim();
      var k = ct.lastIndexOf("=>");
      if (k < 0) break;
      var testText = ct.slice(0, k).trim();
      var bodyText = ct.slice(k + 2).trim();
      cases.push({
        test: testText ? parseExpr(P(tokenizeText(testText))) : null,
        body: parseExpr(P(tokenizeText(bodyText)))
      });
      j++;
    }
    return [{ type: "switch", expr: expr, cases: cases }, j];
  }

  // Bloc = les énoncés consécutifs dont l'indentation est ≥ celle du 1er
  // énoncé du bloc (les niveaux plus profonds sont consommés par l'énoncé qui
  // les a ouverts). Renvoie {list, next}.
  function parseBlock(stmts, i, parentIndent) {
    var list = [];
    if (i >= stmts.length || stmts[i].indent <= parentIndent) return { list: list, next: i };
    var blockIndent = stmts[i].indent;
    while (i < stmts.length && stmts[i].indent >= blockIndent) {
      if (stmts[i].indent > blockIndent) break;   // incohérent → on s'arrête
      var r = parseStatement(stmts, i);
      list.push(r[0]); i = r[1];
    }
    return { list: list, next: i };
  }

  function parseStatement(stmts, i) {
    var text = stmts[i].text, t = text.trim();
    if (t === "import" || t.indexOf("import ") === 0) {
      return [{ type: "import", path: t.replace(/^import\s*/, "").trim() }, i + 1];
    }
    if (t.indexOf("indicator(") === 0 || t.indexOf("study(") === 0) {
      var call = parseExpr(P(tokenizeText(t)));
      var decl = { title: "", shorttitle: "", overlay: false, precision: null };
      if (call.type === "call") {
        var nm = call.named;
        if (nm.overlay && nm.overlay.type === "bool") decl.overlay = nm.overlay.v;
        if (nm.title && nm.title.type === "str") decl.title = nm.title.v;
        if (nm.shorttitle && nm.shorttitle.type === "str") decl.shorttitle = nm.shorttitle.v;
        if (nm.precision && nm.precision.type === "num") decl.precision = nm.precision.v;
        if (!decl.title && call.pos[0] && call.pos[0].type === "str") decl.title = call.pos[0].v;
        if (!decl.shorttitle && call.pos[1] && call.pos[1].type === "str") decl.shorttitle = call.pos[1].v;
      }
      return [{ type: "decl", decl: decl }, i + 1];
    }
    if (isFuncDefHeader(t)) return parseFuncDef(stmts, i);
    if (isInlineFunc(t)) return [parseInlineFunc(t), i + 1];
    if (t === "if" || t.indexOf("if ") === 0) return parseIf(stmts, i);
    if (t === "switch" || t.indexOf("switch ") === 0) return parseSwitch(stmts, i);

    var toks = tokenizeText(t), pr = P(toks);
    if (toks[0] && toks[0].t === "KEYWORD" && toks[0].v === "var") {
      var vd = parseVarDecl(pr); return [vd, i + 1];
    }
    // [series|simple] [type] name = expr  (locale typée)
    if (toks[0].t === "IDENT" && toks[1] && toks[1].t === "IDENT" &&
        toks[2] && toks[2].t === "IDENT" &&
        toks[3] && toks[3].t === "OP" && toks[3].v === "=") {
      pr.i = 4;
      var le = parseExpr(pr);
      return [{ type: "assign", name: toks[2].v, ptype: toks[1].v, expr: le }, i + 1];
    }
    // [type] name = expr  (locale typée)
    if (toks[0].t === "IDENT" && toks[1] && toks[1].t === "IDENT" &&
        toks[2] && toks[2].t === "OP" && toks[2].v === "=") {
      pr.i = 3;
      var le2 = parseExpr(pr);
      return [{ type: "assign", name: toks[1].v, ptype: toks[0].v, expr: le2 }, i + 1];
    }
    // name = / := / += … expr
    if (toks[0].t === "IDENT" && toks[1] && toks[1].t === "OP" &&
        ["=", ":=", "+=", "-=", "*=", "/="].indexOf(toks[1].v) >= 0) {
      var op = toks[1].v;
      pr.i = 2;
      var ae = parseExpr(pr);
      return [{ type: "assign", name: toks[0].v, op: op, expr: ae }, i + 1];
    }
    // expression nue (plot, fill, barcolor, alertcondition, …)
    var be = parseExpr(pr);
    return [{ type: "bare", expr: be }, i + 1];
  }

  function parseProgram(stmts) {
    var prog = { version: null, decl: null, imports: [], functions: {}, statements: [] };
    if (!stmts.length) return prog;
    var base = stmts[0].indent, i = 0;
    while (i < stmts.length && stmts[i].indent >= base) {
      if (stmts[i].indent > base) break;
      var r = parseStatement(stmts, i);
      var node = r[0]; i = r[1];
      if (node.type === "funcDef") prog.functions[node.name] = node;
      else if (node.type === "decl") prog.decl = node;
      else if (node.type === "import") prog.imports.push(node.path);
      else prog.statements.push(node);
    }
    return prog;
  }

  function parse(source) {
    return parseProgram(toLogicalLines(source));
  }

  window.PINEP = { parse: parse, _logical: toLogicalLines, _tokens: tokenizeText };
})();
