const test = require("node:test");
const assert = require("node:assert/strict");
const { minify, gameDifferences, unnamedGameSelectors } = require("./minify-lib");

test("identical rules of different games are merged, even around shared classes", () => {
  const css =
    ".bgagame-azul .player-board{color:#191a21}.bgagame-azul .player-board b{color:red}" +
    ".bgagame-bang .player-board{color:#191a21}";
  const minified = minify(css);
  assert.match(minified, /\.bgagame-azul \.player-board,\.bgagame-bang \.player-board\{color:#191a21\}/);
  assert.deepEqual(gameDifferences(css, minified), []);
});

test("the scope marks don't reach the output", () => {
  assert.doesNotMatch(minify(".bgagame-azul .a:not(.b){color:red}"), /[\ue000-\uf8ff]/);
});

test("rules of one game keep their order", () => {
  const css =
    ".bgagame-azul .a{color:red}.bgagame-azul .b{color:#00f}.bgagame-azul .c{color:red}.bgagame-bang .a{color:#00f}";
  assert.deepEqual(gameDifferences(css, minify(css)), []);
});

test("games named in one selector are one scope", () => {
  const css =
    ":is(.bgagame-one,.bgagame-two) .a{color:red}.bgagame-two .b{color:#00f}.bgagame-one .c{color:red}" +
    ".bgagame-two .c{color:red}";
  assert.deepEqual(gameDifferences(css, minify(css)), []);
});

test("general rules stay before the games', and the header comment first", () => {
  const minified = minify("/*! v1 */.playername{color:red}.bgagame-azul .a{color:red}");
  assert.match(minified, /^\/\*! v1 \*\/\s*\.playername\{color:red\}\.bgagame-azul \.a\{color:red\}$/);
});

test("a lost, altered, added or reordered declaration is reported", () => {
  const css = ".bgagame-azul .a{color:red}.bgagame-azul .b{color:#00f}";
  const cases = [
    [".bgagame-azul .a{color:red}", [/^lost: .*\.b/]],
    [".bgagame-azul .a{color:red}.bgagame-azul .b{color:red}", [/^altered: .*\.b/]],
    [`${css}.bgagame-azul .c{color:red}`, [/^added: .*\.c/]],
    [".bgagame-azul .b{color:#00f}.bgagame-azul .a{color:red}", [/^reordered: /]],
  ];
  for (const [minified, expected] of cases) {
    const problems = gameDifferences(css, minified);
    assert.equal(problems.length, expected.length, minified);
    expected.forEach((message, i) => assert.match(problems[i], message));
  }
});

test("swapping rules of two games is not a difference", () => {
  const css = ".bgagame-azul .a{color:red}.bgagame-bang .b{color:#00f}";
  assert.deepEqual(gameDifferences(css, ".bgagame-bang .b{color:#00f}.bgagame-azul .a{color:red}"), []);
});

test("a game's selector that names no game is reported, general ones aren't", () => {
  const css =
    ".playername{color:red}.bgagame-azul .a{color:red}body:has(.bgagame-bang) .b,:where(body:has(.bgagame-bang)) .c{color:red}";
  assert.deepEqual(unnamedGameSelectors(css), []);
  assert.deepEqual(unnamedGameSelectors(`${css}.bgagame-bang .d,.bang_popin{color:red}`), [".bang_popin"]);
});
