// Minifies the compiled theme, merging identical rules across games.
//
// csso only moves a rule past another when it knows they can't style the same element, so on its
// own it repeats the same `color:#191a21` rule game after game. Its `scopes` option declares
// classes that never meet, which holds for two games (a page has one `.bgagame-<game>`), but it
// rejects a class used in several scopes, such as `.player-board`. So every class of a game's
// selectors gets a private-use character naming its scope, removed once csso is done.
const { minify: cssoMinify, syntax } = require("csso");

const GAME = /\.bgagame-[\w-]+/g;
const MARK = /[\ue000-\uf8ff]/g; // Unicode private use area
const markOf = (scope) => String.fromCharCode(0xe000 + scope);

const gamesOf = (node) => syntax.generate(node).match(GAME) || [];

function eachRule(ast, visit) {
  syntax.walk(ast, { visit: "Rule", enter: visit });
}

// [general rules, rules from the first game on], as src/style.scss imports the games last.
// Minified apart: csso would otherwise take a general rule and a game's for unrelated scopes.
function splitGames(css) {
  const parts = ["", ""];
  let inGames = false;
  syntax.parse(css).children.forEach((node) => {
    inGames ||= node.type === "Rule" && gamesOf(node.prelude).length > 0;
    parts[Number(inGames)] += syntax.generate(node);
  });
  return parts;
}

// Game -> scope number. Games named in one selector (Boomerang's three editions) share a scope.
function gameScopes(ast) {
  const scopes = new Map();
  let next = 0;
  eachRule(ast, (rule) =>
    rule.prelude.children.forEach((selector) => {
      const games = gamesOf(selector);
      if (!games.length) return;
      const known = games.map((game) => scopes.get(game)).filter((scope) => scope !== undefined);
      const scope = known.length ? known[0] : next++;
      for (const [game, old] of scopes) if (known.includes(old)) scopes.set(game, scope);
      for (const game of games) scopes.set(game, scope);
    })
  );
  return scopes;
}

function minifyGames(css) {
  const ast = syntax.parse(css);
  const scopes = gameScopes(ast);
  const classes = new Map(); // scope -> its marked class names
  eachRule(ast, (rule) =>
    rule.prelude.children.forEach((selector) => {
      const [game] = gamesOf(selector);
      if (!game) return;
      const scope = scopes.get(game);
      if (!classes.has(scope)) classes.set(scope, new Set());
      syntax.walk(selector, {
        visit: "ClassSelector",
        enter(node) {
          node.name += markOf(scope);
          classes.get(scope).add(node.name);
        },
      });
    })
  );
  const usage = { scopes: [...classes.values()].map((names) => [...names]) };
  return cssoMinify(syntax.generate(ast), { usage }).css.replace(MARK, "");
}

function minify(css) {
  const [general, games] = splitGames(css);
  return cssoMinify(general).css + minifyGames(games);
}

// Every declaration as the cascade sees it: one per selector and property, the last one winning.
function declarations(css) {
  const found = new Map();
  let position = 0;
  eachRule(syntax.parse(css), (rule) =>
    rule.prelude.children.forEach((selector) => {
      const name = syntax.generate(selector);
      rule.block.children.forEach(({ property, value, important }) => {
        const key = `${name}{${property}}`;
        if (found.has(key) && found.get(key).important && !important) return;
        found.set(key, {
          key,
          property,
          value: syntax.generate(value),
          important: Boolean(important),
          position: position++,
          weight: String(syntax.specificity(selector)),
          games: gamesOf(selector),
        });
      });
    })
  );
  return found;
}

const sameFamily = (a, b) => a === b || a.startsWith(`${b}-`) || b.startsWith(`${a}-`);

// Whether the order of two declarations can decide what a page shows. Errs on the side of yes:
// it knows which games the selectors are for, not which elements they match.
function orderMatters(a, b) {
  return (
    a.weight === b.weight &&
    a.important === b.important &&
    a.value !== b.value &&
    sameFamily(a.property, b.property) &&
    (!a.games.length || !b.games.length || a.games.some((game) => b.games.includes(game)))
  );
}

// The games' selectors that name no game: they would also apply on other games' pages, and
// nothing tells the merging above whose they are. (Rules placed before the first game's
// `.bgagame-` one count as general, so they aren't seen here.)
function unnamedGameSelectors(css) {
  const found = [];
  eachRule(syntax.parse(splitGames(css)[1]), (rule) =>
    rule.prelude.children.forEach((selector) => {
      if (!gamesOf(selector).length) found.push(syntax.generate(selector));
    })
  );
  return found;
}

// What minifying changed in the games' rules, as messages: a declaration lost, added or altered,
// or two swapped where their order can matter. Empty means same rendering. The reference is csso
// without restructuring: values compressed, rules left in the source's order.
function gameDifferences(css, minified) {
  const reference = declarations(cssoMinify(splitGames(css)[1], { restructure: false }).css);
  const actual = declarations(splitGames(minified)[1]);
  const problems = [];
  for (const [key, { value, important }] of reference) {
    const now = actual.get(key);
    if (!now) problems.push(`lost: ${key}`);
    else if (now.value !== value || now.important !== important) problems.push(`altered: ${key}`);
  }
  for (const key of actual.keys()) if (!reference.has(key)) problems.push(`added: ${key}`);

  const kept = [...reference.values()].filter(({ key }) => actual.has(key));
  kept.sort((a, b) => a.position - b.position);
  kept.forEach((a, i) => {
    for (const b of kept.slice(i + 1)) {
      if (orderMatters(a, b) && actual.get(a.key).position > actual.get(b.key).position) {
        problems.push(`reordered: ${a.key} and ${b.key}`);
      }
    }
  });
  return problems;
}

module.exports = { minify, gameDifferences, unnamedGameSelectors };
