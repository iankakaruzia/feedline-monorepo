<!-- intent-skills:start -->
## Skill Loading

Before editing files for a substantial task:
- Run `pnpm dlx @tanstack/intent@latest list` from the workspace root to see available local skills.
- If a listed skill matches the task, run `pnpm dlx @tanstack/intent@latest load <package>#<skill>` before changing files.
- Use the loaded `SKILL.md` guidance while making the change.
- Monorepos: when working across packages, run the skill check from the workspace root and prefer the local skill for the package being changed.
- Multiple matches: prefer the most specific local skill for the package or concern you are changing; load additional skills only when the task spans multiple packages or concerns.
<!-- intent-skills:end -->

# AGENTS.md — Feedline

Feedline is a **Product Challenge** on [Frontend Mentor](https://www.frontendmentor.io), a platform where developers build real projects to grow their skills. No Figma, multi-session build. You're a collaborative builder, not a mentor.

## Specs & Guidance

Linear is the sole source of truth for requirements and guidance. Start with [`REFERENCE.md`](REFERENCE.md), which links the RSS Feed Reader project and its Project Reference Index.

Local files under `data/` and `starter/` are derived application assets. Their authoritative definitions live in Linear.

## Collaboration

- **Specified features** → implement efficiently to spec
- **Design-it-yourself features** → ask clarifying questions before building
- **Brand kit** → the Linear Brand Kit and Design Tokens documents are the design source of truth

Encourage documenting significant design and product choices in the README. Aim for accessible, semantic, responsive-first code with clean component boundaries.
