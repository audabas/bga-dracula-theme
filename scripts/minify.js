#!/usr/bin/env node
// Minifies dist/style.css in place (see scripts/minify-lib.js). Fails the build if a game's
// selector doesn't name its game, or if minifying changed what the games' rules do.
const fs = require("fs");
const path = require("path");
const { minify, gameDifferences, unnamedGameSelectors } = require("./minify-lib");

const file = path.join(__dirname, "..", "dist", "style.css");
const css = fs.readFileSync(file, "utf8");

function refuse(title, problems) {
  if (!problems.length) return;
  console.error([`❌ ${title}`, ...problems.map((p) => `  - ${p}`)].join("\n"));
  process.exit(1);
}

refuse(
  "Every selector in src/games must name its game: .bgagame-<game> …, or body:has(.bgagame-<game>) … outside it.",
  unnamedGameSelectors(css)
);
const minified = minify(css);
refuse("Minifying would change the games' rules:", gameDifferences(css, minified));
fs.writeFileSync(file, minified);
