import { createHash } from "node:crypto";

export function pastePack(profile, provider) {
  if (
    typeof provider !== "string" ||
    !/^[a-z0-9][a-z0-9-]{0,40}$/.test(provider)
  )
    throw new Error("Choose one provider slug.");
  if (!profile.questions.length) throw new Error("Save a question plan first.");
  return {
    domain: profile.domain,
    provider,
    questions: profile.questions.map(({ text }) => ({
      question: text,
      answer: "",
      urls: [],
      collectedAt: "",
    })),
  };
}

export function manualSnapshot(profile, input) {
  const pack = pastePack(profile, input?.provider);
  if (
    input.domain !== profile.domain ||
    !Array.isArray(input.questions) ||
    input.questions.length !== pack.questions.length
  )
    throw new Error(
      "Use the complete paste pack for this product and plan. Leave unanswered entries blank."
    );
  const rows = [],
    answers = [];
  for (const [index, entry] of input.questions.entries()) {
    const { text, branded, intent, words } = profile.questions[index];
    if (
      entry.question !== text ||
      typeof entry.answer !== "string" ||
      entry.answer.length > 150000
    )
      throw new Error(
        "Keep the original question text and order. Answers can be up to 150,000 characters."
      );
    const provider = "manual-" + pack.provider;
    const promptId = createHash("sha256")
      .update(text)
      .digest("hex")
      .slice(0, 20);
    const base = {
      provider,
      promptId,
      prompt: text,
      intent: branded ? "brand_factual" : intent,
      words,
      manual: true,
    };
    if (!entry.answer.trim()) {
      rows.push({ ...base, status: "missing", hasAnswer: false });
      continue;
    }
    const startedAt = Date.parse(entry.collectedAt);
    if (!Number.isFinite(startedAt) || startedAt > Date.now() + 60000)
      throw new Error(
        "Each captured answer needs its actual collectedAt timestamp (ISO 8601)."
      );
    if (!Array.isArray(entry.urls) || entry.urls.length > 100)
      throw new Error("Use an array of up to 100 cited URLs per answer.");
    const citations = entry.urls.map((url, i) => {
      const u = new URL(url);
      if (
        !["https:", "http:"].includes(u.protocol) ||
        u.username ||
        u.password ||
        url.length > 4096
      )
        throw new Error("Provide public HTTP or HTTPS citations.");
      const domain = u.hostname.replace(/^www\./, "");
      const owned = profile.domain.replace(/^www\./, "");
      return {
        url: u.href,
        domain,
        position: i + 1,
        isOwned: domain === owned || domain.endsWith("." + owned),
      };
    });
    const id =
      "manual-" +
      createHash("sha256")
        .update(
          JSON.stringify([provider, text, startedAt, entry.answer.trim()])
        )
        .digest("hex")
        .slice(0, 26);
    rows.push({
      ...base,
      id,
      startedAt,
      status: "success",
      hasAnswer: true,
      citationCount: citations.length,
      ownedCitationCount: citations.filter((c) => c.isOwned).length,
      analysis: "manual",
    });
    answers.push({
      id,
      provider,
      promptId,
      startedAt,
      currentPrompt: text,
      answer: entry.answer.trim(),
      citations,
      mentions: [],
    });
  }
  if (!answers.length)
    throw new Error("Fill in at least one answer before importing.");
  return { version: 1, savedAt: new Date().toISOString(), rows, answers };
}
