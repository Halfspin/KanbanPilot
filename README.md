# Kanban Pilot

✈️ Kanban Pilot

Kanban Pilot is an AI-powered Kanban board that runs locally in docker. The app is designed for project managers who want to spend less time on admin and more time driving progress. Instead of manual clicking, dragging, and typing, you manage the board via a simple, intelligent chat agent.

🌟 What can your Kanban Pilot do?

• Manage workflow: Move cards seamlessly to Done, Archive, or other columns with a simple command.
• Create tasks: Say "Create a user story for the login page," and the agent creates the card for you.
• Delegate responsibility: Change task ownership by asking the agent to assign it to a team member.
• Find information: Ask the agent to retrieve specific cards, blockers, or updates in seconds.

## Run

Requires Docker and a `.env` file in the project root containing `OPENROUTER_API_KEY`.

```bash
./scripts/start.sh      # Mac / Linux
./scripts/stop.sh
```

```powershell
.\scripts\start.ps1     # Windows
.\scripts\stop.ps1
```

Then open http://localhost:8080. Set the `PORT` environment variable to use a different host port.

For Windows Docker hangs or startup errors, see [Docker troubleshooting](docs/Docker_Troubleshooting.md).
