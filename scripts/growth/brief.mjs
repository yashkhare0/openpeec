// Plain text avoids rendering HTML or executable Markdown from a provider.
const clean = (value) =>
  String(value ?? "")
    .replace(/\s+/g, " ")
    .trim();
const day = (value) => new Date(value).toISOString().slice(0, 10);
const count = (n, noun) => n + " " + noun + (n === 1 ? "" : "s");

export function brief(data) {
  const { profile, summary: s, site, comparison } = data;
  const lines = [
    clean(data.brand || profile.brand) + " · AI search audit",
    profile.domain,
    "",
  ];
  if (s) {
    const times = data.rows.map((r) => r.startedAt).filter(Number.isFinite);
    const from = times.length ? day(Math.min(...times)) : "unknown";
    const to = times.length ? day(Math.max(...times)) : "unknown";
    lines.push(
      data.label +
        " · " +
        from +
        (from !== to ? " to " + to : "") +
        " · market " +
        clean(data.market)
    );
    lines.push(
      `${s.answers} of ${count(s.total, "answer")} collected. ${s.blocked} blocked, ${s.pending} pending, ${s.failed} failed, ${s.missing} missing.`,
      `${s.reviewed} of ${count(s.discovery, "discovery answer")} reviewed. Unreviewed recommendations are provisional.`,
      `${count(s.recommended, "recommendation")}, ${count(s.firstChoice, "first choice")}, ${count(s.mentioned, "brand mention")} and ${count(s.cited, "answer")} with owned links across ${count(s.discovery, "discovery answer")}.`,
      `The provider confused the product in ${s.mistaken} of ${count(s.branded, "branded answer")}. ${count(s.unclassified, "unclassified answer")} excluded.`,
      `${count(s.citations, "captured link")} including ${count(s.ownedCitations, "owned link")}. Counts include repeated URLs.`,
      ""
    );
    for (const [title, group] of [
      ["Providers", data.byProvider],
      ["Question wording", data.byLanguage],
      ["Intent", data.byIntent],
    ]) {
      lines.push(title);
      for (const [name, v] of Object.entries(group)) {
        lines.push(
          `  ${clean(name)} · ${v.answers}/${v.total} answered` +
            (v.discovery
              ? ` · ${v.recommended}/${v.discovery} picked, ${v.cited}/${v.discovery} cited`
              : "")
        );
      }
      lines.push("");
    }
    if (data.competitors.length)
      lines.push("Alternatives in discovery answers");
    for (const c of data.competitors) {
      lines.push(
        `  ${clean(c.name)} · ${count(c.recommended, "pick")}, ${count(c.firstChoice, "first choice")}, ${count(c.mentions, "mention")}`
      );
      const example = data.rows.find((r) => c.runIds.includes(r.id));
      const proof = example?.recommendationEvidence.find(
        (p) => p.name === c.name
      )?.evidence;
      if (proof) lines.push("  " + clean(proof) + " (" + example.id + ")");
    }
    if (comparison)
      lines.push(
        "",
        "Compared with " +
          comparison.before +
          " · " +
          comparison.pairs +
          " new matched answers",
        comparison.pairs
          ? `Recommendations changed from ${comparison.recommended.from} to ${comparison.recommended.to}.`
          : "",
        comparison.limitation
      );
  }
  if (site)
    lines.push(
      "",
      "Public site check · " + day(site.scannedAt),
      site.pages.length +
        " pages sampled, " +
        site.findings.length +
        " findings."
    );
  lines.push("", "Priority fixes");
  for (const a of data.actions) {
    lines.push(
      "",
      a.rank + ". " + clean(a.title),
      clean(a.question),
      clean(a.fix)
    );
    if (a.runIds.length) lines.push("Evidence · " + a.runIds.join(", "));
    for (const source of a.sources.slice(0, 3)) {
      if (!URL.canParse(source)) continue;
      const u = new URL(source);
      if (["http:", "https:"].includes(u.protocol))
        lines.push("  " + u.origin + u.pathname);
    }
  }
  lines.push(
    "",
    "Repeat the same questions in the same market, session mode and providers after shipping a change. Check qualified trials separately from recommendations."
  );
  return lines.join("\n");
}
