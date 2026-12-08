# Prompt pack for assistants

A prompt pack lets an AI assistant read and write ThoughtKnot graph blocks in your documents. It needs no code and no
install. You paste one file into the assistant's instructions and attach another as its knowledge. It works in a
Microsoft 365 Copilot agent, a Google Gemini Gem and a ChatGPT custom GPT.

## What is in the pack

- **`instructions.md`** is the assistant's instructions. It says what a graph block is, how to read one aloud, how to
  write one, and the mistakes to avoid. It is under 8,000 characters, so it fits all three products.
- **`reference.md`** is the knowledge file. It holds the format rules and nine worked examples: reading, writing and
  editing.

Both files are in `packages/prompt-pack/` in the repository. They are made from the one format guide by
`scripts/prompt-pack.mjs`. Never edit them by hand. Each opens with a banner that says so. A test fails when they are
out of date.

## Set it up in a Microsoft 365 Copilot agent

1. Open Microsoft 365 Copilot and choose **Agents**, then **Create agent**.
2. Open the **Configure** tab.
3. Paste the whole of `instructions.md` into **Instructions**.
4. Under **Knowledge**, add `reference.md`. If your tenant does not take uploads, keep it in a OneDrive or SharePoint
   folder and add that folder.
5. Give the agent a name, such as "Graph helper", and save it.

Menu names change from time to time. The instructions box is the part that matters.

## Set it up in a Gemini Gem

1. Open Gemini and choose **Gems**, then **New Gem**.
2. Paste the whole of `instructions.md` into **Instructions**.
3. Under **Knowledge**, upload `reference.md`.
4. Name the Gem and save it.

## Set it up in a ChatGPT GPT

1. Open **Explore GPTs** and choose **Create**.
2. Open the **Configure** tab.
3. Paste the whole of `instructions.md` into **Instructions**.
4. Under **Knowledge**, upload `reference.md`.
5. Save the GPT.

## How you use it

Paste a block from your document and ask what it says. Or describe what you want and ask for a block.

Every answer is a proposal. The assistant shows the exact text, says what it changes and asks whether to use it. You
paste it into the document yourself.

## What it cannot do

- **It cannot check its work.** The assistant has no checker, and it says so. Open the note in ThoughtKnot in Obsidian.
  ThoughtKnot flags any problem lines when you open it.
- **It cannot draw.** It can give a plain outline. The drawing comes from ThoughtKnot.
- **It can still get things wrong.** It follows the rules, but a model is not a checker. Read what it proposes.
- **It writes drafts only.** It does not write a locked schema.

## When to use the Cowork skill instead

Where code can run, use the [Copilot Cowork skill](Copilot-Cowork-skill-design) instead. It reads, checks, draws and
edits the blocks with the same library ThoughtKnot uses. It gives the real problems and a real drawing, so nothing
rests on the model's reading. Use the pack where the assistant has no code access.

## The limits it was sized to

The instructions are held to the smallest published limit, 8,000 characters.

- **Microsoft 365 Copilot agents:** instructions may be at most 8,000 characters. See the
  [declarative agent manifest](https://learn.microsoft.com/microsoft-365/copilot/extensibility/declarative-agent-manifest-1.8)
  and [Agent Builder](https://learn.microsoft.com/microsoft-365-copilot/extensibility/agent-builder-build-agents).
- **ChatGPT custom GPTs:** instructions are capped at 8,000 characters, and a GPT takes up to 20 knowledge files. This
  comes from OpenAI's
  [community answers](https://community.openai.com/t/how-can-i-increase-the-ceiling-for-gpt-instructions-beyond-8000-characters/801867),
  not from an OpenAI help page. Check it when you set up.
- **Gemini Gems:** Google publishes no character limit for Gem instructions that we could find. A prompt takes up to
  10 files, says [Google's Gems help](https://support.google.com/gemini/answer/15146780). The pack uses the 8,000
  limit here too, so it is safe.

These were checked on 8 December 2026. Vendors change limits, so check again if a paste is refused.
