// ha-* charter: no filled button (an outline on a see-through face; Start / Stop / Resume with an outline in the
// state colour, the picked preset or mode outlined, not filled) and tiles with a 10 px radius.
import assert from "node:assert/strict";
import { test } from "node:test";
import { sources } from "./source.mjs";

const css = Object.values(sources).join("\n");
// The declarations of every CSS rule with this exact selector at the start of a line.
const rule = (sel) =>
  [...css.matchAll(new RegExp(`(?:^|\\n)[ \\t]*${sel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} \\{([^}]*)\\}`, "g"))].map((m) => m[1]).join(";");

test("charter: no filled button", () => {
  for (const sel of [".pb", ".gb", ".gb.armed", ".seg", ".ps", ".ps.on", '.seg .sv[aria-expanded="true"]']) {
    assert.ok(rule(sel), `${sel} is styled`);
    assert.doesNotMatch(rule(sel), /background/, sel);
  }
  for (const sel of [".gb", ".seg", ".ps"]) assert.match(rule(sel), /border: 1px solid color-mix\(in srgb, var\(--primary-text-color, #212121\) 18%, transparent\)/, sel);
  for (const sel of [".pb", ".gb.armed", ".ps.on"]) assert.match(rule(sel), / 60%, transparent\)/, sel);
  for (const sel of [".pb", ".gb", ".ps"]) assert.match(rule(sel), /border-radius: 18px/, sel);
});

test("charter: tiles with a 10 px radius", () => {
  for (const sel of [".xt", ".tile"]) assert.match(rule(sel), /border-radius: 10px/, sel);
});
