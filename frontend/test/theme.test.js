import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

function page(saved) {
  const meta = { setAttribute(name, value) { this[name] = value; } };
  const document = {
    documentElement: { dataset: {} },
    querySelector: selector => selector === 'meta[name="theme-color"]' ? meta : null,
  };
  const localStorage = {
    getItem: key => key === "qshift.night" ? saved : null,
    setItem(key, value) {
      assert.equal(key, "qshift.night");
      saved = value;
    },
  };
  return { document, localStorage, meta, window: new EventTarget() };
}

test("online and offline pages restore night mode before rendering", () => {
  for (const path of ["../index.html", "../public/offline.html"]) {
    const html = readFileSync(new URL(path, import.meta.url), "utf8");
    const [, script] = html.split("<body")[0].match(/<script>([\s\S]*?)<\/script>/);
    const dark = page("yes");
    runInNewContext(script, dark);
    assert.equal(dark.document.documentElement.dataset.theme, "dark");
    assert.equal(dark.meta.content, "#101827");
    const light = page("no");
    runInNewContext(script, light);
    assert.notEqual(light.document.documentElement.dataset.theme, "dark");
    runInNewContext(script, { document: light.document });
  }
});

test("switch persists, follows other tabs and works with storage blocked", async t => {
  const { document, window, localStorage, meta } = page("no");
  for (const [key, value] of Object.entries({ document, window, localStorage })) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, key, previous);
      else delete globalThis[key];
    });
  }
  const { toggleTheme } = await import("../src/utils/theme.js?test");
  const themes = [];
  window.addEventListener("qshift-theme", () => themes.push(document.documentElement.dataset.theme));
  toggleTheme();
  assert.equal(localStorage.getItem("qshift.night"), "yes");
  assert.equal(meta.content, "#101827");
  toggleTheme();
  assert.equal(localStorage.getItem("qshift.night"), "no");
  assert.equal(meta.content, "#4338ca");
  const sync = (key, newValue) => window.dispatchEvent(Object.assign(new Event("storage"), { key, newValue }));
  sync("other", "yes");
  sync("qshift.night", "yes");
  sync(null, null);
  localStorage.setItem = () => { throw new Error("Blocked"); };
  toggleTheme();
  assert.deepEqual(themes, ["dark", "light", "dark", "light", "dark"]);
});
