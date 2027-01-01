# Carrying on without Antigravity

Use this page if Antigravity is down, changes its plugin format, or is no longer worth its price. Nothing in the vault
depends on it: the data, the web app and the MCP server are ThoughtKnot's own.

## The main jobs

| Job                    | Another MCP client (Claude, Grok, any other)               | Web app                                  |
| ---------------------- | ---------------------------------------------------------- | ---------------------------------------- |
| Search                 | `thoughtknot_search`                                       | Round search button                      |
| Read a record          | `thoughtknot_get`                                          | Open the record                          |
| Propose a note         | `thoughtknot_propose_note`                                 | Gap: a person can write one, an AI can't |
| Review what AIs saved  | Not allowed, on purpose                                    | Review Inbox                             |
| Confirm as official    | Not allowed, on purpose                                    | **Confirm Official**                     |
| Private (Tier 1) vault | Not allowed, on purpose                                    | Unlock on `/`                            |
| See the canvas         | Gap: tools answer in text unless the client shows MCP Apps | `/app`, the same screens as the plugin   |

`packages/thoughtknot/test/plain-mcp-client.test.mjs` runs search, read, propose and review this way in every pull request.

## Switch over

1. **Start the web app:** `npm start --workspace packages/thoughtknot`, then open the address it prints. It uses the same
   vault and Keychain key as the plugin.
2. **Connect another AI** by adding this server to its MCP settings:

   ```json
   {
     "mcpServers": {
       "thoughtknot": { "command": "node", "args": ["/path/to/thoughtknot/packages/thoughtknot/src/mcp-server.mjs"] }
     }
   }
   ```

   For an AI that should see only named topics, add `--profile external-research --topics <id1,id2>` to the arguments.

3. **Check it works:** ask the AI to search for a note you know, then to propose one, and find that note in the Review Inbox.

## Who codes

Claude takes over as primary coder, on `claude/` branches, until Roger says otherwise. Roger decides whether Sara's open
pull requests are finished, handed over or closed. The rules in [ROLES.md](ROLES.md) and
[AGENTS.md](../../AGENTS.md) stay the same.
