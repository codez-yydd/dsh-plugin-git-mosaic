# dsh-plugin-git-mosaic

DeepSeek Harness（DSH）内的本机多仓库 Git 工作台。当前为 **0.2.1**；`package.json` 保持 `private: true`。

![Git Mosaic 双栏工作台](docs/verification-workbench.png)

窄屏（文件列表在上、差异与提交区在下）：

![Git Mosaic 窄屏工作台](docs/verification-narrow.png)

截图来自隔离 DSH profile 与临时测试仓库，不含真实业务源码或差异。

## 0.2.0 重点

0.2.1 补充按文件名保守排除 recovery/backup codes（含 2FA/MFA/OTP 等同类命名，忽略分隔符与大小写，如 `npm_recovery_codes.txt`、`backup-codes.txt`、`recoveryCodes.txt`）；仅含裸数字的恢复码文件也不会进入模型输入。

- **双栏工作台**：左栏用紧凑卡片同时显示多个仓库，展开后可扫读逐文件复选框、来源与状态；右栏显示当前仓库的文件差异、提交草稿与操作，以及「提交历史」「分支」页签。目标仓库始终在右栏顶部标明。
- **文件名优先**：文件行先显示文件名，父目录作为次级省略文本，重命名来源不挤占文件名；完整路径和重命名信息保留在行 tooltip 中。
- **逐文件与组级选择**：组复选框支持全选、取消全选与半选（indeterminate）；冲突项不可勾选。已暂存快照、未暂存工作树改动和未跟踪文件都能勾选；同一路径在已暂存与未暂存组之间互斥，切换来源时自动移除另一来源的选择。
- **暂存所选 → 提交所选**：「暂存所选」只暂存当前仓库中勾选的未暂存/未跟踪文件，保留其他已暂存条目；完成后选择按路径迁移到新的已暂存快照。「提交所选」只提交勾选的已暂存条目，未勾选的已暂存文件仍然暂存，工作树、未暂存改动、其他仓库及真实 index 均不受影响。
- **安全的所选提交**：在 `mkdtemp` 临时目录中用私有 `GIT_INDEX_FILE` 基于 `expectedHead` 构建提交 index，仅复制所选的真实已暂存条目并移除所选删除/重命名的旧路径，再执行正常 `git commit`（含 hooks）。unborn 分支使用空树；失败、取消或 hook 拒绝后清理临时 index，临时快照规则不变。不自动重试，不绕过 hooks。
- **按需生成提交信息**：按钮位于提交草稿旁，只对显式勾选的当前仓库文件调用 DSH 配置的默认模型一次，结果填入草稿且可编辑；不自动暂存、提交或调用工具。详见下方数据发送说明。
- **隐私说明更聚焦**：页面底部不再重复长段落；按钮附近只保留一句「生成会把所选文件的路径和差异发送给 DSH 默认模型。」，完整细节放在按钮/说明的 tooltip 与本文档。
- **工作区下拉只显示标题**：下拉选项仅使用 DSH 工作区 `title`，不显示绝对路径。

## 主要功能

- **原生入口与多仓库发现**：通过 `sidebar.panellist` 与 `main` 插槽注册「Git 工作台」入口，不替换 Shell 或向 `document.body` 追加内容。工作区根目录自身是 Git 仓库时直接使用；否则只发现直属子目录中带 `.git` 的仓库，不递归、不跟随目录符号链接，最多 100 个。目录下拉只显示标题，仓库显示名称、分支和计数。
- **过滤、刷新与展开**：顶部可选择工作区、按仓库名/分支/文件过滤、刷新、展开全部或收起全部；首次加载自动展开所有有改动或读取失败的卡片。
- **差异与暂存**：按冲突 / 已暂存 / 未暂存 / 未跟踪分组；可看暂存区 diff、工作树 diff、未跟踪文本，以及重命名的来源。二进制、大文件、符号链接与空文件只显示明确提示。逐文件保留「暂存」「取消暂存」「标记已解决」及「暂存全部」「取消暂存全部」。
- **暂存、提交与并发保护**：所选提交要求显式的已暂存选择；提交前校验工作流、冲突、HEAD 与完整 `stagedSnapshot`，外部修改暂存区会被拒绝并要求刷新重确认。合并、变基、`git am`、cherry-pick、revert、bisect、sequencer 或未解决冲突期间锁定提交。每个 canonical working tree / Git dir / index 有独立写锁，重复或并发写入返回 `REPO_BUSY`。
- **提交信息生成范围**：仅 `zh` / `en` 两种目标语言（跟随当前界面语言）；最多勾选 60 个文件、总 prompt 输入 24 KiB、单文件 diff 12 KiB；供应商输出限制为 160 tokens / 160 字符，超时 25 秒。服务端只接收选中项与语言，不接收草稿。若生成期间草稿或选择发生变化，返回结果会被丢弃并提示，不覆盖用户输入；加载、成功、跳过数量或错误状态均在提交区内联显示。
- **Git Log 与分支（保留）**：最近 80 个提交的拓扑日志、提交图、引用徽标、提交详情与第一父提交文件 diff；只读分支、上游/领先落后状态、远程分支与标签。

## 安装与使用

要求 DSH `0.3.0-rc.3`（`^0.3.0-rc.3`）、Node.js >= 20、本机可用的 `git`。无构建步骤、无运行时 npm 依赖、无安装脚本。建议先安装到隔离或测试 profile。

```sh
dsh plugin --profile <profile> add /path/to/dsh-plugin-git-mosaic
```

启动或刷新 DSH 后打开「Git 工作台」：

1. 在顶部选择工作区；左栏浏览仓库与文件，点击文件行/主按钮在右栏查看 diff。
2. 用文件或组复选框选择要暂存的未暂存/未跟踪文件，点击「暂存所选」；或直接勾选已暂存快照，填写/生成提交信息后点击「提交所选」。
3. 需要提交信息时点击「生成提交信息」；不选择文件时按钮禁用并提示。
4. 右侧「提交历史」「分支」页签提供日志和只读分支视图。

## 数据发送、Git 与安全边界

- **本体操作是本机 Git**：浏览器只发送 `workspaceId`、不透明 `repoId`、分组、Host 生成的文件 key 和 commit id。Host 校验已注册工作区及 canonical 路径；子进程无 Shell、固定参数、在 `--` 后传字面路径，清除外部 diff/编辑器/继承 Git 环境；每次校验仓库身份并使用固定 `--git-dir` / `--work-tree`。不信任的 `.git` 链接会被拒绝，只有回链和 canonical 路径均核实的 linked worktree 可用。
- **只有点击生成才发送模型内容**：`generateCommitMessage` 只处理当前仓库显式勾选的文件。逐项收集选中路径与 diff，然后通过 Host 的 `ctx.get('llm')` 与 `ctx.get('agentDefaultModel').currentSelection()` 使用 DSH 默认模型，单次调用且无 tools、tool history、sessionId 或 purpose。**发送给模型的是选中文件的路径与差异，以及目标语言**；不发送未选文件、草稿、工作区路径或绝对路径。插件自身不保存这些内容。模型提供方的数据处理仍受 DSH 与所配置供应商条款约束。
- **保守跳过**：凭据型路径（含 recovery/backup codes、2FA/MFA/OTP 恢复码/备份码文件名）、疑似凭据/密钥内容、二进制、符号链接、非 UTF-8、空 diff 或非文本内容不发送；单文件或整体超限时整次拒绝且不调用模型。全部跳过时返回无可用改动的安全错误。已暂存项读取 index 快照；未暂存项读取 HEAD 到完整工作树（含暂存+未暂存）的差异，因此不读取未选文件。生成过程不持有 Git 写锁、不暂存、不提交，也不改变 index。
- **错误脱敏**：模型不可用、超时、取消、工具调用、截断、过长/空输出、输入超限等映射为固定安全错误码与中文/英文提示，不把供应商原始错误、请求或响应泄露到 UI。请求取消会中止信号；不自动重试。
- **所选提交隔离**：`stageSelected` 是一次针对所选路径的 `git add -A -- ...`，不改动其他 index 条目。`commit` 的临时 index 只复制所选且仍为 stage 0 的真实 index 条目，只移除所选已暂存删除/重命名的 `oldPath`；随后在临时 index 上校验并执行正常提交。真实 index 字节、未选已暂存项、未暂存改动、未跟踪文件及其他仓库保持不变；git hooks 正常执行，hook 拒绝时 HEAD 与真实 index 不变。临时目录在结束时清理。
- **API 与资源限制**：Host 只注册 `POST /api/gitMosaic`（Connection 认证、buffered、loopback/Origin 围栏）；请求体上限 64 KiB，各动作字段严格白名单，拒绝未知 action 与额外字段。动作集合：`scan`、`stageFile`、`unstageFile`、`stageAll`、`unstageAll`、`stageSelected`、`commit`、`generateCommitMessage`、`diff`、`log`、`branches`、`commitDetail`、`commitDiff`。Git 单次超时读 8 秒、写 30 秒，输出上限状态 2 MiB、diff 384 KiB、未跟踪文本 256 KiB、日志 1 MiB；取消/超时/超限会终止进程组并等待退出后释放 FIFO 容量（最多 4）。
- **文件读取边界**：未跟踪与选中读取都经仓库内无符号链接检查并使用 `O_NOFOLLOW` 打开普通文件；所有 diff 带 `--no-ext-diff --no-textconv`，只读命令用 `core.fsmonitor=false` 与 `GIT_OPTIONAL_LOCKS=0`。

## 代码结构

| 文件 | 作用 |
| --- | --- |
| `host.js` | Host 入口：注入 `workspaceRegistry`、`connection`，通过 `ctx.get` 连接 `llm` 与 `agentDefaultModel` |
| `client.js` | Client 原生扩展：双栏工作台、选择/草稿状态、按需生成、差异/日志/分支与内联主题样式 |
| `lib/api.js` | 动作白名单、schema 与 JSON/Content-Type/大小校验、安全错误映射 |
| `lib/git-service.js` | 发现、身份验证、状态/差异、选择校验、暂存所选、临时 index 提交、生成输入收集、日志/分支 |
| `lib/llm.js` | DSH 默认模型适配：单次无工具流式调用、取消/超时、输出校验与错误脱敏 |
| `lib/runner.js` | Git 可执行文件查找、环境清理、固定参数、只读加固、信号量与进程组终止 |
| `lib/porcelain.js` | porcelain v2 / 日志 / 引用 / name-status / 提交详情解析 |
| `lib/errors.js` | 安全 typed error |
| `package.json`, `git-mosaic.yml`, `locale/*.json`, `icon.svg` | DSH bundle/client 清单、私有标记、补丁、本地化描述与图标 |
| `test/*.test.js` | 核心、Runner、API、选择/生成、LLM、Host 接线、Client 静态与清单测试 |

## 验证

本机 macOS、DSH `0.3.0-rc.3`、Git `2.54.0`、Node.js `v20.19.5`。所有 Git 写验证只用临时仓库并清理；未对真实业务仓库执行写操作，也未在工作区外保留业务 diff 内容。

```sh
npm test
npm run check
```

- **自动化**：`npm test` 共 **36 个顶层测试**全部通过。保留原 25 个核心/API/Client/Runner 测试，并新增选择/生成/LLM 测试与 1 个真实 `apply(ctx)` Host 接线测试：真实临时仓库的所选提交、index 字节不变、未选 staged/worktree/其他仓库不变、hook 失败回滚、unborn、selected 迁移、凭据/超限/取消/错误脱敏、无 session/tool 的单次模型桩请求、默认模型未注册、输出规范化、Host 通过 `ctx.get` 解析模型，以及合成裸数字 recovery/backup codes 文件名被跳过且其路径与内容不进入模型桩输入。`npm run check` 对全部入口与模块做语法检查。
- **隔离 DSH 真实页面（无头 Chrome）**：官方 `dsh plugin add` 到临时 `web` profile 后用 `--no-open --port 0` 启动。验证双栏布局、文件名优先与 tooltip、工作区下拉仅标题、复选框不打开 diff 且不滚动、组级全选/取消/半选、同路径互斥、窄屏点文件自动滚到右侧差异、无需横向溢出、草稿与生成状态内联显示；点击文件行时右侧显示对应 diff 与来源。
- **真实 Host + 临时模型桩**：在隔离 profile 中临时插入假 adapter 并把默认模型指到 `mosaic-stub/stub-model`（仅临时目录，不调用真实模型）。真实 `ctx.get('llm')` / `agentDefaultModel` 路径成功完成一次无工具、无 session 的请求；捕获确认请求只有 `maxTokens/messages/model/provider/signal/system`，内容仅包含当前勾选的路径与 diff，不含未选文件、草稿或工作区路径。验证了生成中改草稿会丢弃结果、成功生成可编辑且不改 Git、`local-secret.txt` 被跳过且内容不进入模型、UI「暂存所选」按路径迁移选择、最后通过 UI「提交所选」只提交两个选中文件，其余 staged、unstaged、untracked 与其他仓库保持不变。
- **原只读检查**：通用脚本对任意非 Git 父目录只做 `scan(fresh: true)` 只读数量统计，不展示或传输真实业务内容；不把真实用户目录写入文档或测试。

## 当前限制

- 不含 push / fetch / pull、分支切换/创建/删除、tag 写操作、cherry-pick/revert/reset/rebase/stash、hunk/行级暂存、amend、签名控制或冲突编辑器；冲突仅检测、锁定提交并允许外部解决后暂存。
- 只发现直属仓库；嵌套仓库、目录符号链接和非标准 `.git` 文件不处理（真实 linked worktree 除外）；最多 100 个仓库。
- 文件级 diff，不提供并排视图；单次 diff 384 KiB、未跟踪文件 256 KiB、最近 80 个提交、界面单次最多 2000 行，超出有提示。非 UTF-8 路径/文本可能显示不完整；超大仓库可能读超时并在该仓库卡片报错。
- 模型生成依赖 DSH 已配置可用的默认模型与 provider；无默认模型或路由未注册时按钮可点但返回安全错误，不自动切换模型、不自动重试、不调用工具。模型服务是否可用、计费、限流与数据处理受 DSH/供应商配置约束；本仓库只用临时模型桩验证，未发送真实外部模型请求。
- 本机 macOS 已实测；Windows 的进程组终止/路径大小写分支未在实机验证；未在真实桌面 Electron 进程做端到端验证。
- 只读状态有 750 ms 短缓存以降低连续读取开销；「刷新」绕过缓存。写后清理相关差异/历史缓存并继续保留有效草稿与选择。

## 许可证

MIT（见 `LICENSE`）。
