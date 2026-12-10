# Bot Hub / Bot 总控台 for Paseo

[中文说明](#zh-cn) | [English](#english)

> **跨服务器、跨项目的 Bot 总控台插件**：把多台计算节点上的项目仓库、主对话审批（Needs You）、作战室分组调度、**GPU 训练延时验收 & 夜间无人值守自动修复**、多引擎实时切换与防污染分层记忆整合在一个总控中心里。
>
> **Cross-server, cross-project Bot control hub for Paseo**: Unifies repositories across servers, a subagent-filtered Needs You inbox, a Bot-grouped Project War Room, **delayed GPU watchers & bounded overnight auto-fix**, live provider/model/thinking switching, and anti-pollution layered Markdown memory.

### 界面预览 / Screenshots

| Control Bots & Avatars | Cross-Server War Room |
| :---: | :---: |
| ![Control Bots](docs/bots-hosts.png) | ![War Room](docs/war-room.png) |

| Autonomous Watchers & Schedules | Needs You Inbox |
| :---: | :---: |
| ![Schedules](docs/schedules.png) | ![Needs You](docs/needs-you.png) |

---

<a id="zh-cn"></a>

## 中文说明

### 一、Bot Hub 能帮你干什么？

如果你同时在多台机器上跑代码或做科研（例如：本地写论文 LaTeX，在远程 GPU 服务器 `gpu-node-1` 上跑训练脚本，同时推进多个仓库/课题），传统做法要么逐台机开终端盯屏，要么在几十个 Subagent 噪声里翻找报错。**Bot Hub** 让你像带一个真正的研究生/工程项目经理团队一样工作：

1. **只盯关键阻塞，不被 Subagent 刷屏（Needs You 全局收件箱）**
   - 自动聚合所有在线主机的 `待审批权限`、`等待输入`、`运行失败` 会话；
   - 自动过滤 Subagent 与后台辅助对话，只保留核心/项目主对话，并支持按**核心项目**开关筛选、直接在收件箱内嵌回复/审批或一键跳转原主机标签页。
2. **跨服务器按课题 / 负责 Bot 分组作战（跨机项目作战室 War Room）**
   - 不再按机器物理隔离找仓库：可以把本机论文仓库和远程 GPU 实验仓库同时绑定给同一个「负责 Bot」或打上统一课题标签；
   - 支持按 **负责 Bot / 课题标签 / 主机** 分组查看，项目卡片内直接**展开活跃主对话列表**跳转原会话，或一键把选中项目交办给指定 Bot、批量派发隔离 Git Worktree Worker。
3. **2 小时后自动醒来验收，半夜出 bug 自动诊断修复（自主延时盯盘与自愈引擎）**
   - 启动需要跑 2 小时的 GPU 训练或耗时构建后，不用干等也不用自己定闹钟——你可以让 Bot（或自己在「定时与盯盘」里）设一个 **120 分钟延时检查** 或 **周期巡检**；
   - 到点后主控 Daemon 自动唤醒 Bot 检查状态与日志；如果半夜遇到报错、OOM、NaN 或卡死，Bot 会按预设策略（`仅只读报告` / `自动诊断修复` / `自动修复并通知`）派发隔离 Worktree Worker 修复并重启运行，受 `maxFollowUps` 轮次上限保护（绝不无限死循环），结果通过桌面/手机通知推送给你。
4. **对话顶栏实时切换引擎、模型与思考强度**
   - 在与 Bot 对话时，直接点选 **Provider（引擎）/ Model（模型）/ 思考强度（Thinking Effort）/ 执行模式（Mode）** 与动态扩展开关，支持热切换而无需重配整个项目，同时内置可自定义的快捷指令胶囊。
5. **可编辑、防污染的分层 Markdown 记忆体系（Bot 控制台 / Brain Studio）**
   - 在控制台直接查看、卡片化编辑或热重载：
     - `GLOBAL_POLICY.md`（全网总规范，约束所有 Bot 行为并禁止把一次性报错写死进长期记忆）
     - `USER.md`（人类工作习惯与科研/工程偏好）
     - `<bot-id>/SYSTEM_PROMPT.md`、`SOUL.md`、`MEMORY.md`、`HEARTBEAT.md`
     - `<bot-id>/memory/YYYY-MM-DD.md`（每日流水日志与长期记忆分离，避免长期记忆被日志污染）
6. **Dot 风格极简头像 + 科研博士 / 工程模板**
   - 安装后不强制塞默认 Bot，由你按需创建；提供极简 SVG Dot 头像选择器，并内置多套 **科研博士跨项目论文管理**（论文全景总控、顶刊审稿与返修、跨机实验与数据口径核对等）及工程研发模板。

---

### 二、与 Orca Bots 及普通 Bot 插件的核心区别

| 对比维度 | Orca Bots / 普通单机 Bot 插件 | **Bot Hub (Bot 总控台)** |
| :--- | :--- | :--- |
| **跨主机架构** | 单 Bot 强绑定单台机器；跨机协作只能靠多机各自部署或群聊 `@` 喊话 | **单点主控管理全网**：只需装在主控机，即可通过 **Paseo App 透明桥接 + Daemon 互联双通道** 统一查看和调度所有服务器（如本地 + 远程 GPU 节点） |
| **Needs You 信噪比** | 常把所有子任务、后台会话混在一起，多任务并发时容易被 Subagent 刷屏 | **原生过滤 Subagent 与后台会话**，只显示核心/项目主对话，并支持「设为核心项目」做二级聚焦 |
| **项目视角** | 按单机目录或平铺列表展示，仓库与负责 Bot 之间缺少显式从属关系 | **跨机作战室（War Room）**：显式绑定归属 Bot 与课题标签，支持按 Bot/标签/主机分组，卡片内直接展开活跃主对话或一键交办 Bot |
| **定时与夜间自愈** | 多为固定周期 Cron，缺少长任务延时验收与半夜失败后的有界自动修复闭环 | **延时唤醒 + 周期巡检 + 夜间自动修复**：Bot 可自主调用 `fleet_schedule_followup` 设 2h 延时验收，按 `report_only` / `auto_fix` / `notify_and_fix` 策略自愈并通过 `maxFollowUps` 限制链式续约上限 |
| **记忆防污染机制** | 单文件 `MEMORY.md` 缺少分层约束，容易堆满一次性报错堆栈和流水账 | **五层分层记忆**：`GLOBAL_POLICY.md` + `USER.md` + `SOUL.md` + 精炼 `MEMORY.md` + `memory/YYYY-MM-DD.md` 每日日志分离 |
| **对话内模型调参** | 通常绑定固定引擎/默认模型，切换模型或思考强度不够直观 | **内置运行时控制条**：在 Bot 聊天框上方实时热切换 Provider、Model、Thinking Effort、Mode 与 Provider 动态开关 |
| **零冷启动模板** | 需要从零手写 Prompt 和规则 | 内置极简 Dot 头像选择器与 **科研博士多论文协同 / 实验盯盘 / 审稿返修 / 工程研发** 等开箱即用模板 |

---

### 三、安装与使用

#### 前置要求
- 已安装并运行 **Paseo `>= 0.20.2`**（客户端与主控机 Daemon 均需满足）。
- 已在 Paseo 客户端开启插件功能：**Settings -> Plugins -> Enable plugins**。

#### 从 GitHub 一键安装

```bash
# 方式 1：GitHub 简写（推荐）
paseo plugin install github:fallsnow2011/Paseo-bot-hub --ref main

# 方式 2：完整 HTTPS Git URL
paseo plugin install https://github.com/fallsnow2011/Paseo-bot-hub.git --ref main
```

检查状态与日志：

```bash
paseo plugin ls
paseo plugin logs bot-hub
```

> **关于半夜无人值守自动修复的提示**：Paseo 客户端打开时，App 内在线的主机会自动桥接给 Bot；但如果你希望**晚上合上电脑 / 关掉客户端后**主控机后台 Daemon 依然能到点唤醒 Bot 并自动连接远程主机修复任务，请在 **Bot 总控台 -> Bot 与主机** 添加 Daemon 互联（或在主控机执行 `paseo host add <daemon地址> --label <名称>`）。

#### 更新 / 重载 / 卸载

```bash
paseo plugin update bot-hub
paseo plugin reload bot-hub
paseo plugin remove bot-hub
```

---

<a id="english"></a>

## English Documentation

### 1. What Can Bot Hub Do?

If you manage codebases or research workflows across multiple machines (e.g., drafting LaTeX manuscripts locally while running multi-hour GPU training jobs on a remote GPU node like `gpu-node-1`), **Bot Hub** gives you a single control plane inside Paseo:

1. **Signal-First Needs You Inbox**: Aggregates pending permission requests, input prompts, and failures across all connected hosts while automatically filtering out noisy subagents and background helper sessions, with inline chat triage and Core project filtering.
2. **Cross-Server Project War Room**: Assign repositories on different servers to specific Bots and topic tags. Switch between flat, **By Bot**, **By Topic Tag**, and **By Host** views; expand live main conversations right inside each project card to jump into their tabs; hand selected projects to a Bot; or batch-dispatch isolated Git worktree workers.
3. **Autonomous Delayed Watchers & Bounded Overnight Auto-Fix**: Kick off a 2-hour GPU training run and schedule a delayed follow-up check (either from the **Schedules** tab or by letting the Bot call `fleet_schedule_followup`). When the timer fires, the daemon wakes the Bot to inspect progress. If an overnight crash, OOM, NaN, or stall happens, the Bot acts according to `report_only`, `auto_fix`, or `notify_and_fix`, dispatches an isolated worktree fix/retry worker, enforces `maxFollowUps` chain limits to prevent infinite loops, and pushes desktop/mobile alerts.
4. **Live Runtime Bar in Chat**: Switch **Provider**, **Model**, **Thinking Effort**, **Execution Mode**, and dynamic provider controls inline above Bot chat, alongside customizable Quick Prompt chips.
5. **Anti-Pollution Layered Markdown Memory (Brain Studio)**: Inspect, edit in card/raw Markdown mode, preview the effective composed prompt, and hot-reload `GLOBAL_POLICY.md`, `USER.md`, `SYSTEM_PROMPT.md`, `SOUL.md`, `MEMORY.md`, `HEARTBEAT.md`, and `memory/YYYY-MM-DD.md` under `$PASEO_HOME/bots/`.
6. **Dot-Style Avatars & Ready-to-Use Templates**: Clean installation with zero forced default bots; create Bots with inline SVG Dot avatars and templates tailored for **PhD multi-paper research management**, peer-review rebuttal tracking, experiment checks, and cross-host software engineering.

---

### 2. Core Differences vs. Orca Bots & Typical Bot Plugins

| Capability | Orca Bots / Single-Host Bot Plugins | **Bot Hub (`bot-hub`)** |
| :--- | :--- | :--- |
| **Multi-Host Control** | Each Bot is bound to a single machine; cross-machine work requires per-host bots or `@` mentions | **Single Control Plane + Dual-Channel Bridge**: Install on one control host to orchestrate both **Paseo App-bridged hosts** and **daemon-linked hosts** (`paseo host add`) |
| **Needs You Noise Control** | Often surfaces raw subagent and internal tool sessions mixed with main threads | **Main Project Conversations Only**: Excludes subagents/background helpers by default, with per-project **Core** pinning |
| **Project Organization** | Flat host/directory lists with no explicit Bot ownership | **War Room**: Bind Bots and topic tags across hosts, group views by Bot/tag/host, expand live workers inline, and hand missions straight to a Bot |
| **Delayed & Overnight Recovery** | Static cron jobs without chained follow-up limits or post-failure self-healing | **One-Shot Delayed + Recurring Watchers**: `fleet_schedule_followup` with `report_only` / `auto_fix` / `notify_and_fix` policies and `maxFollowUps` guardrails |
| **Memory Hygiene** | Single `MEMORY.md` easily polluted by transient stack traces and turn logs | **5-Layer Separation**: Global rules (`GLOBAL_POLICY.md`), human profile (`USER.md`), persona (`SOUL.md`), durable `MEMORY.md`, and daily notes (`memory/YYYY-MM-DD.md`) |
| **In-Chat Model Controls** | Static provider/model configuration | **Live Runtime Bar**: Hot-switch Provider, Model, Thinking Effort, Mode, and provider options right above chat |
| **Templates & Personas** | Blank setup from scratch | Built-in Dot SVG avatars plus **PhD paper portfolio / rebuttal / experiment QA** and **engineering** templates |

---

### 3. Installation & Local Development

Requires **Paseo `>= 0.20.2`** with plugins enabled (**Settings -> Plugins -> Enable plugins**).

```bash
# Install from GitHub (recommended)
paseo plugin install github:fallsnow2011/Paseo-bot-hub --ref main

# Or via HTTPS Git URL
paseo plugin install https://github.com/fallsnow2011/Paseo-bot-hub.git --ref main
```

Manage the installed plugin:

```bash
paseo plugin ls
paseo plugin logs bot-hub
paseo plugin update bot-hub
paseo plugin reload bot-hub
paseo plugin remove bot-hub
```

Local development & tests:

```bash
npm install
npm run typecheck
npm test
paseo plugin install /absolute/path/to/Paseo-bot-hub
```

---

## Repository Layout

- `paseo-plugin.json`: Plugin manifest (`id: "bot-hub"`, `requirements.paseo: ">=0.20.2"`)
- `index.client.tsx` & `client/`: Cross-platform UI (React Native / Web / Desktop)
- `index.server.ts` & `server/`: Daemon persistence, dual-channel host pool, `FleetScheduler`, `AttentionWatcher`, and Bot tools
- `shared/`: Zod RPC/subscription schemas, agent filters, Dot avatars, and role templates
- `tests/`: Vitest unit test suite

## License

MIT
