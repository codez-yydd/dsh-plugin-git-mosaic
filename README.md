# dsh-plugin-git-mosaic

DeepSeek Harness（DSH）内的本机多仓库 Git 工作台。当前为 **0.3.0**；`package.json` 保持 `private: true`。

![Git Mosaic 深色宽屏工作台](docs/verification-workbench.png)

深色窄屏（文件列表在上，差异与底部提交区在下）：

![Git Mosaic 深色窄屏工作台](docs/verification-narrow.png)

截图来自隔离 DSH profile 与临时**合成**仓库，不含真实业务源码或真实差异。

## 0.3.0 重点

- **修复提交信息生成**：OpenCode Go 的每次文本请求需要稳定会话路由标识；DSH 的 pi-ai 适配器只在 `sessionId` 存在时添加 `x-opencode-session`。生成现在为每个独立辅助任务创建组件自有、不可预测的 opaque UUID，作为 `sessionId` 沿同一次 `prepareCall → stream` 路径稳定传递，并带公开的辅助 purpose `git-mosaic-commit-message`；不创建或借用真实 Agent 会话，不读取用户身份。
- **短任务的推理与输出预算**：不再沿用默认选择中的 `max` 推理和 160-token 上限。通过 `ctx.llm.prepareCall()` 的公开 `configure(controls, model)` 回调，按模型 capability 选择 `off` / `none` / `minimal` / `low`，若均不支持则取最低可用档；非推理或已关闭推理用 160 tokens，需要推理时最高 2048 tokens，并受模型 `defaultMaxTokens` 限制。仍只使用 DSH 已配置的默认 provider/model，不改用户全局默认、不自动切换模型。
- **安全故障诊断**：同一模型桩/真实桌面路径区分 finish 的 `stop`、`max-tokens`、`tool-calls`、`aborted`、`error` 与安全 failure code/HTTP status；超时、输出截断、限流、额度、认证、模型不可用、空/过长/不可用输出分别映射到固定安全错误码与可操作文案。Host 只记录短结构：`provider/model`、所选 `reasoningEffort`、`maxTokens`、`finishKind`、安全 `failureCode`、整数 `httpStatus`、`hasText`、耗时；**不记录** provider 原始错误 message、请求/响应正文、凭据、diff 或 draft。UI 可显示同一安全诊断。
- **模型可见**：`scan` 响应附带从已认证本机 API 解析的 `generation` 元数据（仅 provider/model 与可用性，不含密钥或 URL）；提交区生成按钮附近持续显示实际默认模型，不可用时明确标注。
- **平面编辑器式深色工作台**：移除逐仓库灰底圆角卡片和外框；仓库之间用细分隔线，单行仓库标题/分支/计数，文件缩进显示文件名（父目录淡色次级，重命名来源留在 tooltip），勾选/选中只用轻背景和短色条；右栏差异/提交为无外框编辑器式布局，右栏目标仓库、更改/历史/分支导航与底部提交动作区保持可见，避免被吸顶工具栏盖住。空 diff 只是无边框提示，不画表单式虚线框。
- **Diff 正确性与可扫读性**：用锚定 hunk 正则 `^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@` 同时恢复旧/新行号，支持多个 hunk、增删及内容恰好以 `---` / `+++` 开头的行；隐藏原始 `diff --git`、`index`、`---`、`+++` 等头部。纯重命名/复制、权限/模式变更等无 hunk 情况显示简短摘要。冲突 combined diff（`@@@` / `@@@ ... @@@`）保留完整内容和各父前缀的 `+/-` 语义，不伪造旧/新行号。长行自动换行，增删语义颜色保留。
- **保留并压缩既有能力**：逐文件/组级 tri-state 勾选、同路径暂存/未暂存互斥、暂存所选→按路径迁移→提交所选、私有临时 index 的正常 hooks 提交、真实 index/未选 staged/工作树/其他仓库隔离、凭据型路径与疑似秘密内容保守跳过、总输入 24 KiB/单文件 12 KiB/最多 60 文件限制均保留。恢复码/备份码文件名（含 2FA/MFA/OTP、大小写/分隔符/紧邻写法）继续在读取内容前排除。

## 主要功能

- **原生入口与多仓库发现**：通过 `sidebar.panellist` 与 `main` 插槽注册；工作区根目录是 Git 仓库时直接使用，否则仅发现直属子目录中带 `.git` 的仓库，最多 100 个，不跟随目录符号链接。工作区下拉只显示标题，不显示绝对路径。
- **过滤、刷新与展开**：顶部可过滤仓库/分支/文件、刷新、展开或收起全部；首次加载自动展开所有有改动或读取失败的仓库。
- **差异与暂存**：按冲突/已暂存/未暂存/未跟踪分组；可看暂存快照、工作树完整文件、未跟踪文本、重命名来源；二进制、大文件、符号链接、空文件有明确提示。逐文件暂存/取消暂存/标记已解决及全部暂存/取消。
- **安全的所选提交**：提交只使用明确勾选的已暂存条目；`mkdtemp` 私有 `GIT_INDEX_FILE` 基于 `expectedHead` 构建，复制真实 index 的所选 stage 0 条目并移除所选删除/重命名的旧路径，运行正常 `git commit`（含 hooks），不写真实 index；失败/取消后清理临时目录，不重试。提交前校验工作流、冲突、HEAD 与完整 `stagedSnapshot`，写锁按 canonical 仓库隔离。
- **历史与分支（只读）**：最近 80 个提交拓扑日志/提交图/引用、选中提交详情与第一父提交 diff；本地/远程分支、上游/领先落后、标签查看。
- **辅助生成不自动写 Git**：生成仅填入可编辑草稿；若请求期间草稿或选择变化则丢弃结果并提示，不覆盖输入；不暂存、不提交、不改 index。

## 安装与使用

要求 DSH `0.3.0-rc.3`（`engines.dsh: ^0.3.0-rc.3`）、Node.js >= 20、本机可用的 `git`；无构建步骤、无运行时 npm 依赖、无安装脚本。建议先在隔离或测试 profile 验证。

```sh
dsh plugin --profile <profile> add /path/to/dsh-plugin-git-mosaic
```

打开侧边栏「Git 工作台」：选择工作区，在左侧展开仓库并点击文件查看差异；用复选框选择文件，必要时「暂存所选」，填写或点击「生成提交信息」，再「提交所选」。右侧「提交历史」「分支」页签保留日志和只读分支视图。

## 数据发送、Git 与安全边界

- **只有点击生成才调用模型**：只处理当前仓库显式勾选的条目；按需读取所选路径的暂存快照或工作树差异，通过 Host 的 `ctx.get('llm')` / `ctx.get('agentDefaultModel').currentSelection()` 单次调用默认模型。发送内容仅为所选文件路径与 diff、系统提示及目标语言；不发送未选文件、草稿、工作区路径或绝对路径。凭据型路径（`.env*`、密钥、恢复/备份码等）、疑似秘密模式、二进制、符号链接、非 UTF-8、空 diff/不允许类型跳过；全部不可用则不发请求。
- **辅助请求契约**：`purpose: 'git-mosaic-commit-message'`、组件自有 `sessionId`（每任务随机 UUID）；无 tools、toolHistory、真实会话或用户身份字段。适配器按公开 DSH 契约将需要的信息映射到传输层；本插件不读取、打印或保存凭据。
- **错误安全**：模型不可用、超时、截断、限流、额度、认证、provider error、工具调用、空/过长输出都替换为固定错误码/文案；安全诊断只含白名单分类元数据，不包含 provider 原始错误 message、正文、密钥或 URL。请求可取消，不自动重试。
- **本机 Git 加固**：浏览器只传 `workspaceId`、不透明 `repoId`、分组、Host 生成的 key、commit id 与所选引用；Host 校验已注册工作区、canonical 路径、仓库身份和 linked worktree 契约；子进程无 Shell、全局 `--literal-pathspecs`、`--` 后传字面路径、固定 `--git-dir/--work-tree`、清理继承 Git/diff/editor 环境、只读 `core.fsmonitor=false`、diff `--no-ext-diff --no-textconv`。读取用 `O_NOFOLLOW`/普通文件检查。
- **连接与限制**：Host 通过 `ctx.connection.fetch.register` 注册认证的 `POST /api/gitMosaic`（缓冲请求体、64 KiB 上限、严格 action 字段白名单）；动作含 `scan`、`stageFile`、`unstageFile`、`stageAll`、`unstageAll`、`stageSelected`、`commit`、`generateCommitMessage`、`diff`、`log`、`branches`、`commitDetail`、`commitDiff`。Git 读 8 秒/写 30 秒超时，输出限制状态 2 MiB、diff 384 KiB、未跟踪文本 256 KiB、日志 1 MiB；取消/超时/超限终止进程组后再释放并发名额（最多 4）。状态短缓存 750 ms，刷新/写后清理。

## 验证

本机 macOS、DSH `0.3.0-rc.3`、Node.js `v20.19.5`。自动化与页面验证只使用临时合成仓库/模型桩；真实桌面验收只点选唯一合成差异，不读真实业务仓库、恢复码或凭据。

```sh
npm test
npm run check
```

- **自动化**：`npm test` 共 **38 个顶层测试**全部通过。覆盖原功能与安全边界，并新增：合成默认模型请求的 purpose、隔离 UUID 路由标识、推理最低档与 2048 预算、特殊 finish/错误分类与安全诊断、Host fake Llm `prepareCall(configure)` 接线、UI 模型元数据、diff 解析（起点 16、第二 hunk、`---`/`+++` 内容、原始头隐藏、纯重命名/模式摘要、无伪造行号的 combined hunk）。`npm run check` 对 host/client/lib 全部语法检查通过。
- **隔离 DSH 真实页面**：临时 `web` profile + 合成仓库，无头 Chrome 深色/浅色/700px 窄屏验证：平面双栏、单行仓库头、文件名/淡目录、选中短线+轻底、无虚线空态、固定右栏与底部提交区、滚动时仓库标题不被吸顶栏遮挡、点击文件（不点复选框）才加载 diff、窄屏无横向溢出且点文件自动滚到详情、增删颜色与 16/18/36 行号正确、无原始 Git 头。路由 stub 验证限流/截断/成功文案与诊断显示，且请求不含 draft。
- **真实桌面与真实默认模型（合成文件）**：已由 Codex 在真实 DSH Desktop 对唯一合成测试文件点击生成并成功回填提交信息；默认模型为 `opencode-go / deepseek-v4.1-flash`。另用临时 fake adapter 验证真实 `ctx.get('llm')`/`agentDefaultModel` 路径：只向模型桩传入选中路径与 diff，凭据/恢复码内容不进入请求，生成中改草稿/选择会丢弃结果，暂存所选后的路径迁移与最终只提交所选文件均不破坏其他 staged/worktree/仓库。
- **原只读发现**：对非 Git 父目录只做通用只读数量统计，不把任何真实业务路径、仓库名或差异写入本文档/测试/模型。

## 当前限制

- 不含 push/fetch/pull、分支写操作、tag 写操作、cherry-pick/revert/reset/rebase/stash、hunk/行级暂存、amend、签名控制或冲突编辑器；冲突期间仅检测并锁定提交。
- 只发现直属仓库；嵌套仓库、目录符号链接与非标准 `.git` 文件不处理（真实 linked worktree 除外）；最多 100 个仓库。
- 文件级 diff，不提供并排视图；单次 diff 384 KiB、未跟踪文件 256 KiB、最近 80 个提交、界面单次最多 2000 行；超限有提示。非 UTF-8 路径/文本可能显示不完整；大仓库可能读超时并在该仓库卡片报错。
- 生成依赖 DSH 已配置且可用的默认 provider/model 与其支持的推理档；OpenCode Go 路由识别依赖 DSH/pi-ai 按 `sessionId` 注入协议头。不同模型/供应商的实际限流、额度、内容策略和数据处理受其配置约束。Provider 原始错误仅用于安全分类，不入库、不显示、不发送到其他服务。
- macOS 已实测；Windows 路径/进程组分支未实机验证。

## 许可证

MIT（见 `LICENSE`）。
