/* global __dirname */
// Read source only. Dynamic URLs, proxy rewrites, authorization, bodies and responses
// need separate verification. A match is not proof of a successful HTTP request.
const path = require('node:path');
const fs = require('node:fs');
const ts = require('typescript');
const root = path.resolve(__dirname, '../..');
const at = (file) => path.resolve(root, file);
const normalize = (url) => '/' + url.split(/[?#]/)[0].split('/').filter(Boolean).join('/');
function visitFiles(folder, include, inspect) {
  for (const item of fs.readdirSync(at(folder), { withFileTypes: true })) {
    const name = folder + '/' + item.name;
    if (item.isDirectory()) visitFiles(name, include, inspect);
    if (!item.isFile() || !name.endsWith('.ts') || /\.(test|spec|d)\.ts$/.test(name)) continue;
    const src = fs.readFileSync(at(name), 'utf8');
    if (include.test(src)) inspect(ts.createSourceFile(name, src, ts.ScriptTarget.Latest, true));
  }
}
// Only follow simple local constants and helpers. Never execute client modules.
function variants(expr, names = new Map(), depth = 0) {
  if (!expr || depth > 10) return [];
  const read = (value) => variants(value, names, depth + 1);
  const join = (left, right) => left.flatMap((a) => right.map((b) => a + b)).slice(0, 32);
  if (ts.isStringLiteralLike(expr)) return [expr.text];
  if (ts.isParenthesizedExpression(expr) || ts.isAsExpression(expr)) return read(expr.expression);
  if (ts.isIdentifier(expr)) {
    const value = names.get(expr.text);
    return Array.isArray(value) ? value : read(value);
  }
  if (ts.isConditionalExpression(expr)) return [...read(expr.whenTrue), ...read(expr.whenFalse)];
  if (ts.isTemplateExpression(expr)) {
    let values = [expr.head.text];
    for (const span of expr.templateSpans) {
      const parts = read(span.expression);
      values = join(values, parts.length ? parts : [':param']).map((v) => v + span.literal.text);
    }
    return values;
  }
  if (ts.isBinaryExpression(expr) && expr.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    const right = read(expr.right);
    return join(read(expr.left), right.length ? right : [':param']);
  }
  if (ts.isCallExpression(expr) && ts.isIdentifier(expr.expression)) {
    const fn = names.get(expr.expression.text);
    if (!fn || Array.isArray(fn) || !ts.isArrowFunction(fn)) return [];
    const local = new Map(names);
    fn.parameters.forEach((p, i) => {
      const parts = read(expr.arguments[i] ?? p.initializer);
      local.set(p.name.getText(), parts.length ? parts : [':param']);
    });
    return variants(fn.body, local, depth + 1);
  }
  return [];
}
const source = (file, node) =>
  file.fileName + ':' + (file.getLineAndCharacterOfPosition(node.getStart()).line + 1);
function field(object, name) {
  return object.properties.find((p) => ts.isPropertyAssignment(p) && p.name.getText() === name)?.initializer;
}
function paths(argument) {
  if (!argument) return [''];
  if (ts.isArrayLiteralExpression(argument)) return argument.elements.flatMap(paths);
  if (ts.isObjectLiteralExpression(argument)) return paths(field(argument, 'path'));
  return variants(argument);
}
function routes() {
  const registered = [],
    unknown = [];
  visitFiles('../zwanga-backend/src', /@Controller\s*\(/, (file) => {
    for (const cls of file.statements.filter(ts.isClassDeclaration)) {
      const prefix = ts
        .getDecorators(cls)
        ?.find(
          (d) => ts.isCallExpression(d.expression) && d.expression.expression.getText() === 'Controller',
        );
      if (!prefix) continue;
      const bases = paths(prefix.expression.arguments[0]);
      for (const method of cls.members.filter(ts.isMethodDeclaration)) {
        for (const { expression } of ts.getDecorators(method) ?? []) {
          if (!ts.isCallExpression(expression)) continue;
          const verb = expression.expression.getText().toUpperCase();
          if (!/^(GET|POST|PUT|PATCH|DELETE|HEAD|ALL|OPTIONS)$/.test(verb)) continue;
          const tails = paths(expression.arguments[0]);
          if (!bases.length || !tails.length) unknown.push(source(file, method));
          for (const base of bases)
            for (const tail of tails)
              registered.push({
                verb,
                url: normalize(base + '/' + tail),
                at: source(file, method),
              });
        }
      }
    }
  });
  return { registered, unknown };
}
function clients(folder) {
  const calls = [],
    unknown = [];
  visitFiles(folder, /\b(query|url)\s*:/, (file) => {
    const names = new Map();
    for (const item of file.statements.filter(ts.isVariableStatement)) {
      if (!(item.declarationList.flags & ts.NodeFlags.Const)) continue;
      for (const decl of item.declarationList.declarations) names.set(decl.name.getText(), decl.initializer);
    }
    function walk(node) {
      if (ts.isPropertyAssignment(node) && node.name.getText() === 'query') {
        const fn = ts.isIdentifier(node.initializer) ? names.get(node.initializer.text) : node.initializer;
        if (!fn || (!ts.isArrowFunction(fn) && !ts.isFunctionExpression(fn))) {
          unknown.push(source(file, node));
          return;
        }
        const body = fn.body;
        const available = argumentPaths(node, fn, names);
        let seen = false;
        function record(expr) {
          if (!expr) return;
          if (ts.isParenthesizedExpression(expr)) return record(expr.expression);
          if (ts.isConditionalExpression(expr)) {
            record(expr.whenTrue);
            record(expr.whenFalse);
            return;
          }
          const obj = ts.isObjectLiteralExpression(expr) ? expr : null;
          const urls = variants(obj ? field(obj, 'url') : expr, available);
          if (
            obj &&
            obj.properties.some((p) => ts.isShorthandPropertyAssignment(p) && p.name.text === 'method')
          )
            return;
          const method = obj && field(obj, 'method');
          const verbs = method ? variants(method, names) : ['GET'];
          // Do not combine independent lists of verbs and URL branches.
          if (verbs.length !== 1 || (obj && obj.properties.some(ts.isSpreadAssignment))) return;
          for (const url of new Set(urls.filter((u) => u && !/^(https?:|:param)/.test(u)).map(normalize))) {
            calls.push({ verb: verbs[0].toUpperCase(), url, at: source(file, expr) });
            seen = true;
          }
        }
        function returns(n) {
          if (ts.isReturnStatement(n)) record(n.expression);
          else if (!ts.isFunctionLike(n)) ts.forEachChild(n, returns);
        }
        if (ts.isBlock(body)) returns(body);
        else record(body);
        if (!seen) unknown.push(source(file, node));
        return;
      }
      ts.forEachChild(node, walk);
    }
    walk(file);
  });
  return { calls, unknown };
}
// Read finite string unions on destructured RTK arguments. Unknown alternatives
// keep the whole field dynamic instead of silently discarding a possible path.
function argumentPaths(query, fn, constants) {
  const names = new Map(constants);
  const pattern = fn.parameters[0]?.name;
  const builder = query.parent.parent;
  const arg = ts.isCallExpression(builder) ? builder.typeArguments?.[1] : undefined;
  if (!pattern || !ts.isObjectBindingPattern(pattern) || !arg || !ts.isTypeLiteralNode(arg)) return names;
  for (const binding of pattern.elements) {
    if (binding.dotDotDotToken || !ts.isIdentifier(binding.name)) continue;
    const key = (binding.propertyName ?? binding.name).getText();
    const type = arg.members.find((m) => ts.isPropertySignature(m) && m.name.getText() === key)?.type;
    if (!type || !ts.isUnionTypeNode(type) || type.types.length > 32) continue;
    const choices = type.types.map((member) => {
      if (ts.isLiteralTypeNode(member) && ts.isStringLiteralLike(member.literal)) return member.literal.text;
      if (
        ts.isTemplateLiteralTypeNode(member) &&
        member.templateSpans.every((span) => span.type.kind === ts.SyntaxKind.StringKeyword)
      ) {
        return member.head.text + member.templateSpans.map((span) => ':param' + span.literal.text).join('');
      }
      return undefined;
    });
    if (choices.every(Boolean)) names.set(binding.name.text, choices);
  }
  return names;
}
function matches(server, client) {
  if (server.verb !== client.verb && server.verb !== 'ALL') return false;
  const a = server.url.split('/'),
    b = client.url.split('/');
  return a.length === b.length && a.every((v, i) => v === b[i] || v.startsWith(':'));
}
function inspect() {
  const server = routes();
  const report = { serverRoutes: server.registered.length, unresolvedServer: server.unknown };
  for (const [app, folder] of [
    ['mobile', 'store/api'],
    ['admin', '../zwanga-admin/lib/features'],
  ]) {
    const { calls, unknown } = clients(folder);
    const internal = calls.filter((c) => !c.at.startsWith('store/api/mapboxApi.ts:'));
    const unmatched = internal.filter((c) => !server.registered.some((s) => matches(s, c)));
    report[app] = {
      examined: internal.length,
      matching: internal.length - unmatched.length,
      external: calls.length - internal.length,
      unmatched,
      unresolved: unknown,
    };
  }
  return report;
}
if (require.main === module) {
  const report = inspect();
  console.log(JSON.stringify(report, null, 2));
  if (process.argv.includes('--check') && (report.mobile.unmatched.length || report.admin.unmatched.length))
    process.exitCode = 1;
}
module.exports = { inspect, matches, normalize, routes };
