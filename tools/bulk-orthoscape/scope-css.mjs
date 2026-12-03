import fs from "node:fs";
import postcss from "postcss";
const file = fs.readdirSync("dist").find(name => name.endsWith(".css"));
const css = postcss.parse(fs.readFileSync("dist/" + file, "utf8"));
css.walkRules(rule => {
  rule.selectors = [...new Set(rule.selectors.map(selector =>
    [":root", "html", "body", "#root"].includes(selector) ? ".ortho-explorer" : ".ortho-explorer " + selector
  ))];
});
fs.writeFileSync("dist/explorer.css", css.toString() + "\n" + fs.readFileSync("peo.css","utf8"));
const cells = postcss.parse(fs.readFileSync("single-cell.css", "utf8"));
const shared = new Set([":root", "*", "body", ".app", ".main", "header", "header h1", "header label", "header .spacer", "aside", "aside.left", "aside.right", ".map", ".scatter-container"]);
cells.walkRules(rule => {
  if (rule.parent.type === "atrule" && rule.parent.name.endsWith("keyframes")) return;
  const selectors = rule.selectors.filter(selector => !shared.has(selector));
  if (selectors.length === 0) rule.remove();
  else rule.selectors = selectors.map(selector => ".ortho-explorer .single-cell-mode " + selector);
});
fs.appendFileSync("dist/explorer.css", "\n" + cells.toString() + "\n");
