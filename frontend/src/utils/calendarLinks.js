export function subscriptionUrl(feed, provider) {
  const url = new URL(feed);
  const webcal = "webcal://" + url.host + url.pathname;
  if (provider === "google") {
    const target = new URL("https://calendar.google.com/calendar/render");
    target.searchParams.set("cid", webcal);
    return target.href;
  }
  return webcal;
}

export function samePeriod(link, range) {
  return link?.from === range.from && link?.to === range.to;
}

export function periodText(link) {
  return [link.from, link.to].map(value => value.split("-").reverse().join("/")).join(" – ");
}
