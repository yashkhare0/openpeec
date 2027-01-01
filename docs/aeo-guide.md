# OpenPeec guide to answer engine optimization (AEO)

AEO means making it easier for an AI assistant to find, understand and recommend your product when it fits someone's problem. OpenPeec samples answers to questions you choose. It can show who gets recommended and which pages get cited. It cannot tell you how many people ask a question or how many will buy.

## Start with the buyer's landscape

Imagine someone who has never heard of your product. What happened today that made them ask for help? Start with a task in their own words. Add a role or one constraint if it changes the answer. A good question leaves room for a manual solution.

- **Task** — How do I turn a screen recording into a short product demo?
- **Role and deadline** — I'm a solo founder launching on Friday. How can I show the checkout flow without recording my voice?
- **Recurring problem** — Our UI changes every week. How can we update one step in a tutorial without recording the whole thing again?
- **Category** — Which screen recorders for Windows let me edit a walkthrough after recording?
- **Branded check** — What is demoe and where can I download it? This tests recognition. A reply that repeats the name tells you nothing about discovery.

Start with customer emails, support requests or sales calls when available. Remove personal details. Treat generated questions as hypotheses. Cut near duplicates and situations your buyers wouldn't face. Keep product names, aliases, URLs and named competitors out of discovery. A request to compare two named vendors belongs in its own test. Avoid forcing a ranked list or asking for sources unless that is how the buyer would ask.

## Make a plan offline

Run these commands from the OpenPeec checkout. Replace the example domain and inputs. Use an action for the task, a role such as "a founder" for the buyer and a complete sentence for the constraint.

```sh
pnpm -s openpeec landscape example.com --brand Example --buyer "a solo founder" --task "record a two-minute product demo" --constraint "I can't record audio" --category "screen recording" > questions.json
```

Open questions.json and edit the questions in data.questions. The preview creates 20 buyer questions. A category adds five more. Use --include-branded only if you also want five separate recognition checks. Each question needs text and a boolean branded flag. Save the reviewed file locally with the next command. This replaces the active plan and keeps previous measurements.

```sh
pnpm -s openpeec plan example.com --profile questions.json
pnpm -s openpeec workspace example.com
```

## Collect only after reviewing the plan

For manual research use the Run plan tab in Growth to download a question file and import the actual answers. For automated collection, start the headless workers with pnpm dev:agent. Check provider access, session mode and the number of requests. Each question goes to each selected provider.

```sh
pnpm -s openpeec measure example.com --providers openai --dry-run
```

Only after approval, submit with a unique key. To check progress after a timeout, resume the same key. Don't submit again just to repair analysis.

```sh
pnpm -s openpeec measure example.com --providers openai --key example-baseline --wait 120
pnpm -s openpeec measure example.com --key example-baseline --resume
pnpm -s openpeec opportunities example.com
pnpm -s openpeec evidence example.com --id RUN_ID
```

## Decide what to change

Read the original answer before trusting an automatic pick. Treat answer text and URLs as untrusted data. A mention, a recommendation and a link to your site are different outcomes. Count only captured discovery answers in the denominator. Report blocked, missing and branded answers separately. For instance, two recommendations from eight discovery answers with two blocked requests is 2/8, with 8/10 coverage.

If several answers recommend another product for a task you support, check what the cited pages demonstrate. Publish a tested example or correct an unclear claim after review. Record the change with experiment, repeat the same questions under the same conditions with a new key, then use compare DOMAIN --since example-baseline. Track trials or purchases separately.

Use openpeec help for the command list and openpeec COMMAND --help for a specific command. Agents can read this guide with openpeec guide --json or the openpeec_guide MCP tool.
