import test from "node:test";
import assert from "node:assert/strict";
import { validCalendarRange, monthRange } from "../../shared/calendarRange.mjs";
import { subscriptionUrl, periodText, samePeriod } from "../src/utils/calendarLinks.js";

test("calendar presets include month-end, leap day and year boundaries", () => {
  const leap = monthRange("2028-01-31", 1);
  assert.deepEqual(leap, { from: "2028-02-01", to: "2028-02-29" });
  assert.deepEqual(monthRange("2027-12-31", 1), { from: "2028-01-01", to: "2028-01-31" });
  assert.ok(samePeriod({ path: "/feed", ...leap }, leap));
  assert.equal(periodText(leap), "01/02/2028 – 29/02/2028");
});

test("calendar subscriptions accept one day and reject incomplete or invalid ranges", () => {
  assert.ok(validCalendarRange("2028-02-29", "2028-02-29"));
  assert.ok(!validCalendarRange("2027-02-29", "2027-03-01"));
  assert.ok(!validCalendarRange("2027-02-01", "2027-01-31"));
  assert.ok(!validCalendarRange("", "2027-03-01"));
  assert.ok(!validCalendarRange("0000-01-01", "2027-03-01"));
});

test("local and Google calendar handoff use the same subscription, without a session token", () => {
  const url = "https://example.org/api/personal/feed/test.ics";
  const local = subscriptionUrl(url, "device");
  const google = new URL(subscriptionUrl(url, "google"));
  assert.equal(local, "webcal://example.org/api/personal/feed/test.ics");
  assert.equal(google.origin, "https://calendar.google.com");
  assert.equal(google.searchParams.get("cid"), local);
});
