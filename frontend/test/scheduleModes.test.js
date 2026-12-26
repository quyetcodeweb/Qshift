import test from "node:test";
import assert from "node:assert/strict";
import { modeSummary, settingRows } from "../src/utils/scheduleModes.js";

test("preview lists only modes returned by the scheduler", () => {
  for (let mask = 0; mask < 16; mask++) {
    const settings = Object.fromEntries(settingRows.map(({key}, i) => [key, Boolean(mask & (1 << i))]));
    const summary = modeSummary(settings);
    for (const {key,title} of settingRows) assert.equal(summary.includes(title), settings[key]);
  }
  assert.equal(modeSummary(), "Không bật tùy chọn ưu tiên");
});
