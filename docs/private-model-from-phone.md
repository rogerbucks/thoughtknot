# Use a private model from Obsidian on your iPhone

> **Historical / Archived note:** This guide documents the pre-streamline Obsidian plugin (archived at git tag
> `archive/pre-studio-streamline`). Active ThoughtKnot lives in `packages/thoughtknot/` as a local Node 24+ PWA and
> Tier 2 MCP App using embedded SQLCipher 4 storage and loopback/Tailscale oMLX Vision endpoints.

A private model runs on your own computer, so what you send it stays on your own machines. On a phone, `localhost`
means the phone itself. So the phone needs another way to reach the computer. This page shows one, using Tailscale.

The example name below, `my-mac.example.ts.net`, is a placeholder. Use the name your own Tailscale shows.

## What you need

- A computer that runs LM Studio or Ollama, and stays awake while you use it.
- Tailscale on that computer and on the phone, signed in to the same tailnet.
- HTTPS turned on for your tailnet, in the Tailscale admin page under DNS.

## On the computer

1. Start the model server. LM Studio listens on port 1234 once its local server is on. Ollama listens on port 11434.
2. Put Tailscale in front of it, so it answers over https. For LM Studio run `tailscale serve --bg 1234`. For Ollama run
   `tailscale serve --bg 11434`.
3. Run `tailscale serve status`. It prints the https address, for example `https://my-mac.example.ts.net`.
4. For Ollama, name the model you pulled, such as the one `ollama list` shows. For LM Studio, load a model first.

`tailscale serve` shares the port with your tailnet only. It does not put the model on the public internet. Do not use
`tailscale funnel`, which does.

## In Obsidian on the phone

1. Open the ThoughtKnot settings and turn on the AI models.
2. Under Add from a service, choose LM Studio on another of your machines, or Ollama on another of your machines.
3. Replace the example address with your own, for example `https://my-mac.example.ts.net/v1`.
4. Type the model's name as the server lists it. A key is optional: leave it empty unless you set one.
5. Press Test connection. It asks the address for its list of models and sends no note text. It says plainly whether
   the address answered.

## Why https, and why not a home network address

ThoughtKnot refuses plain `http://` to any address except this device. What is sent could be read on the way. iOS also
tends to block plain http to a local network address. A Tailscale https name avoids both.

## If the test fails

- **Could not be reached.** Check that the phone shows Tailscale as connected, and that the computer is awake.
- **Answered with a status.** The address is right but the server refused. Check the path ends in `/v1`, and the key.
- **Not tested.** The address is not one ThoughtKnot may use. The message says why.

A model at this kind of address stays marked private. The ceiling of its classification still applies at every send.
