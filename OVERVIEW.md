# Bot Hub

Cross-server Bot hub for Paseo with a unified Needs You inbox, a cross-host project War Room, autonomous delayed and recurring watchers with optional overnight auto-fix, multi-provider runtime controls, and layered Markdown memory.

## How it works

Bot Hub runs on your primary Paseo control host and coordinates agents across connected servers:

- **Unified Needs You inbox**: Filters out subagents and background helpers to surface only main project conversations waiting for permission approval, user input, or error recovery across all connected hosts, with optional Core project pinning and inline chat triage.
- **Cross-Server War Room**: Aggregates projects across online hosts with grouping by assigned Bot, topic tag, or host. Each project card lets you expand active main conversations to open their tabs directly, hand selected projects to a Bot, dispatch parallel workers, or schedule a watcher.
- **Autonomous delayed watchers and overnight auto-fix**: A daemon-side scheduler executes one-shot delayed checks (such as checking a 2-hour GPU training job) and recurring interval patrols. Bots can call `fleet_schedule_followup`, `fleet_list_schedules`, and `fleet_cancel_schedule`, respect bounded follow-up chain budgets (`maxFollowUps`), and follow `report_only`, `auto_fix`, or `notify_and_fix` policies.
- **Multi-provider runtime bar and Brain Studio**: Switch a Bot's provider, model, thinking effort, execution mode, and provider-specific controls directly above chat, and edit `GLOBAL_POLICY.md`, `USER.md`, `SYSTEM_PROMPT.md`, `SOUL.md`, `MEMORY.md`, `HEARTBEAT.md`, and daily notes under `$PASEO_HOME/bots/`.
- **Dot avatars and role templates**: Includes PhD research paper management templates and general engineering templates with selectable inline SVG avatars.
- **Dual-channel host discovery**: Bridges hosts connected in the Paseo app for UI operations and Bot tools while the app is open, and uses daemon-linked hosts (`paseo host add`) for unattended background patrols and overnight checks.

## Setup

- Requires Paseo `0.20.2` or newer on both the app and the control daemon, with plugins enabled under **Settings -> Plugins -> Enable plugins**.
- Link remote servers under **Bot Hub -> Bots & Hosts** (or via `paseo host add` on the control daemon) if you want scheduled tasks and notifications to run unattended after closing the Paseo app.
- Create your own Bots in **Bot Hub -> Bots & Hosts** from blank or preset templates, and choose each Bot's provider/model in chat or set a default under **Settings -> Plugins -> Bot Hub**.

## Capabilities and limits

- Reads and writes Bot profiles, project metadata, artifact records, schedules, and Markdown memory files inside `$PASEO_HOME/bots/` (`registry.json`, `schedules.json`, `GLOBAL_POLICY.md`, `USER.md`, and per-Bot Markdown files).
- Lists projects, workspaces, and agents across connected hosts and creates workspaces or sends prompts to agents when initiated by the user or by an enabled Bot tool / active schedule.
- Sends desktop and mobile push notifications when workers need approval, fail, or trigger scheduled alerts (configurable under **Settings -> Plugins -> Bot Hub**).
- Unattended overnight execution on remote hosts requires daemon-to-daemon pairing; app-bridged hosts are reachable only while the Paseo app session stays connected.
