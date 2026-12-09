# Bot 总控台

面向 Paseo 的跨服务器 Bot 总控台插件，提供全局 Needs You 收件箱、跨机项目作战室、支持夜间故障自动诊断修复的自主延时/定时盯盘引擎、多引擎运行时控制条与分层 Markdown 记忆库。

## 工作原理

Bot 总控台运行在主控机的 Paseo Daemon 上，并统一协调多台已连接服务器上的项目与会话：

- **Needs You 全局收件箱**：自动过滤 Subagent 与后台辅助会话，仅聚焦核心/项目主对话中等待审批、需要人工输入或报错的会话，支持按核心项目筛选及内嵌对话审批。
- **跨机项目作战室**：聚合所有在线主机上的项目仓库，支持按负责 Bot、课题标签或主机分组展示；卡片内可直接展开活跃主对话列表一键跳转原标签页、将所选项目一键交办给指定 Bot、批量派发隔离 Worktree Worker 或发起定时盯盘。
- **自主延时盯盘与夜间自动修复**：服务端后台调度器支持一次性延时唤醒（如 2 小时后验收 GPU 训练任务）与周期循环巡检。Bot 可在对话中自主调用 `fleet_schedule_followup`、`fleet_list_schedules`、`fleet_cancel_schedule`，并受 `maxFollowUps` 续约轮次上限与 `report_only` / `auto_fix` / `notify_and_fix` 处置策略约束。
- **多引擎控制与 Bot 控制台**：支持在对话顶部热切换引擎（Provider）、模型、思考强度与权限模式；内置控制台可直接管理 `GLOBAL_POLICY.md`、`USER.md`、`SYSTEM_PROMPT.md`、`SOUL.md`、`MEMORY.md`、`HEARTBEAT.md` 与每日日志。
- **头像与角色模板**：提供极简 Dot 风格头像与科研博士论文管理、通用跨机研发等创建模板，默认安装不预置冗余 Bot。
- **双通道主机发现**：App 已连接的主机自动透明桥接给 Bot 工具；通过 `paseo host add` 绑定 Daemon 互联后，可在关闭客户端的情况下继续无人值守巡检。

## 环境配置

- 需要 Paseo `0.20.2` 及以上版本（客户端与主控机 Daemon 均需满足），并在 **Settings -> Plugins -> Enable plugins** 开启插件功能。
- 如需半夜关闭客户端后仍向远端服务器自动修复或巡检，请在 **Bot 总控台 -> Bot 与主机** 添加 Daemon 互联（或执行 `paseo host add`）。
- 在 **Bot 总控台 -> Bot 与主机** 点击新建 Bot 即可开始使用，也可在 **设置 -> 插件 -> Bot 总控台** 配置默认引擎与通知轮询间隔。

## 能力与限制

- 仅读写 `$PASEO_HOME/bots/` 目录下的配置文件、项目元数据、定时任务记录、产物索引与 Markdown 记忆文件。
- 仅在用户主动操作、已启用对应工具权限的 Bot 调用或已激活的定时任务触发时，查询各主机项目/会话状态、创建工作区或向 Worker 发送指令。
- 跨机任务遇到待审批、失败或定时告警时会推送桌面与手机通知（可在插件设置中关闭或调整频率）。
- 仅通过 Paseo App 桥接而未做 Daemon 互联的远端主机，依赖客户端在线状态；Daemon 互联主机支持完全无人值守执行。
