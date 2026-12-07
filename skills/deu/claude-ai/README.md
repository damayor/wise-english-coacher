# Syncing `/deu` — three copies

| Where | File | How it talks to D1 | Sync |
|---|---|---|---|
| Claude Code (CLI/VS Code) | `skills/deu/SKILL.md` (symlinked from `~/.claude/skills/deu/SKILL.md`) | `wrangler` via Bash | automatic — edit the repo file |
| claude.ai Project | `deu-berichter/project-instructions.md` | Cloudflare D1 connector | manual: paste into the Project's custom instructions |
| claude.ai Skill (any chat) | `skills/deu/claude-ai/deu/SKILL.md` → `skills/deu/claude-ai/deu.zip` | Cloudflare D1 connector | manual: upload the zip |

## Upload the claude.ai skill (any chat)

1. Edit `skills/deu/claude-ai/deu/SKILL.md` if needed. Keep it in line with `skills/deu/SKILL.md`; the
   only differences are the frontmatter (`allowed-tools` removed), the D1 section
   (connector instead of `wrangler`) and `created_at` (no `date -u`).
2. Rebuild the zip from `skills/deu/claude-ai/`: `zip -r deu.zip deu` (the zip must contain the
   folder `deu/` with `SKILL.md` inside).
3. claude.ai → Settings → Capabilities → Skills → upload `deu.zip`
   (replace the existing `deu` skill when updating).
4. Make sure the Cloudflare Developer Platform connector is enabled and authorised.
5. Test in a fresh chat: `/deu` + one German sentence, then check that `mistakes_de` got
   a row with `context` set to that single sentence.

## When the schema or rules change

Update all three copies. The Worker does not read any of them, but `/deu` is the only
writer of `mistakes_de`, so a stale copy writes rows the reminder cannot use (e.g. no
`context`).
