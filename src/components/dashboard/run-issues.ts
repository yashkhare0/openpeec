export function needsRetry(run: { status: string }) {
  return run.status === "failed" || run.status === "blocked";
}

export function runIssue(run: {
  status: string;
  responseSummary?: string;
  warnings?: string[];
}) {
  if (!needsRetry(run)) return;

  const notes = [run.responseSummary, ...(run.warnings ?? [])].join(" ");
  if (
    /proxy authentication failed|ERR_INVALID_AUTH_CREDENTIALS.*proxy|407 proxy/i.test(
      notes
    )
  ) {
    return {
      label: "Proxy authentication failed",
      hint: "Check the proxy credentials on the runner before retrying.",
    };
  }
  if (/proxy configuration error/i.test(notes)) {
    return {
      label: "Proxy configuration error",
      hint: "Check the runner’s proxy settings and allowed destinations before retrying.",
    };
  }
  if (
    /proxy connection failed|ERR_(?:PROXY|TUNNEL)_CONNECTION_FAILED|NS_ERROR_PROXY_CONNECTION_REFUSED/i.test(
      notes
    )
  ) {
    return {
      label: "Proxy connection failed",
      hint: "Check that the runner can reach the proxy before retrying.",
    };
  }
  if (
    /required login|requires? (?:a )?(?:login|sign.in)|please log in/i.test(
      notes
    )
  ) {
    return {
      label: "Sign-in required",
      hint: "Open Session in Providers, sign in, then enable Stored and retry.",
    };
  }
  if (run.status === "blocked") {
    return {
      label: "Access blocked",
      hint: "Check provider access and session settings before retrying.",
    };
  }
  if (/timed out|timeout|before timing out|within \d+ms\b/i.test(notes)) {
    return {
      label: "Timed out",
      hint: "The run exceeded its time limit. Check the runner and provider connection.",
    };
  }
}
