# The Project Management MVP web app

## Business Requirements

This project is building a Project Management App. Key features:
- A user can sign in
- When signed in, the user sees a Kanban board representing their project
- The Kanban board has fixed columns that can be renamed
- The cards on the Kanban board can be moved with drag and drop, and edited
- There is an AI chat feature in a sidebar; the AI is able to create / edit / move one or more cards

## Limitations

For the MVP, there will only be a user sign in (hardcoded to 'user' and 'password') but the database will support multiple users for future.

For the MVP, there will only be 1 Kanban board per signed in user.

For the MVP, this will run locally (in a docker container)

## Technical Decisions

- NextJS frontend
- Python FastAPI backend, including serving the static NextJS site at /
- Everything packaged into a Docker container
- Use "uv" as the package manager for python in the Docker container
- Use OpenRouter for the AI calls. An OPENROUTER_API_KEY is in .env in the project root
- Use `openai/gpt-oss-120b` as the model
- Use SQLLite local database for the database, creating a new db if it doesn't exist
- Start and Stop server scripts for Mac, PC, Linux in scripts/

## Starting Point

The MVP now has a Next.js static frontend, FastAPI authentication/board/chat routes and SQLite persistence in one Docker image. Parts 1-5 of PLAN_V2 address deployment/test isolation, save/authentication reliability, dependencies, AI validation and keyboard movement. Part 6 records documentation and integrated verification.

## Color Scheme

- Accent Yellow: `#ecad0a` - accent lines, highlights
- Blue Primary: `#209dd7` - links, key sections
- Purple Secondary: `#753991` - submit buttons, important actions
- Dark Navy: `#032147` - main headings
- Gray Text: `#888888` - supporting text, labels

## Coding standards

1. Use latest versions of libraries and idiomatic approaches as of today
2. Keep it simple - NEVER over-engineer, ALWAYS simplify, NO unnecessary defensive programming. No extra features - focus on simplicity.
3. Be concise. Keep README minimal.
4. IMPORTANT emoji and image rules:
   - Allowed: emojis and images in the UI (user-facing text and links, which live in the frontend `.tsx` files), and in README.md.
   - Not allowed: emojis anywhere else in code (identifiers, comments, logs), in code documentation (docs/, AGENTS.md files, CLAUDE.md, commit messages) or in AI answers (the in-app assistant's replies).
   - Enforced by `backend/tests/test_no_emojis.py`, which fails if a repository file outside those places contains an emoji.
5. When hitting issues, always identify root cause before trying a fix. Do not guess. Prove with evidence, then fix the root cause.

## Working documentation

All documents for planning and executing this project will be in the docs/ directory.
Please review the docs/PLAN.md document before proceeding.
Treat PLAN.md as historical design; use docs/PLAN_V2.md for the current remediation checklist and actual verification status.
