# dsh-plugin-git-mosaic

DeepSeek Harness（DSH）内的独立、本机多仓库 Git 工作台。当前为 **0.1.0 首版**；`package.json` 保持 `private: true`。

![Git Mosaic 多仓库工作台](docs/verification-workbench.png)

## 已实现范围

- **原生全局入口**：通过 DSH 原生 `sidebar.panellist` 与 `main` 插槽注册侧边栏「Git 工作台」入口，打开独立主面板；不替换 Shell、不改 DSH 应用根节点、不向 `document.body` 追加内容。
- **工作区选择与多仓库同屏**：面板读取 DSH 已注册工作区，支持选择框、过滤、展开全部、收起全部和刷新。选一次工作区后，所有仓库以**纵向卡片**同时显示；首次加载自动展开所有有改动或读取失败的卡片，多个卡片可同时保持展开，不使用“一次只能看一个仓库”的下拉面板。
- **仓库发现**：先检查工作区根目录自身是否为 Git 仓库；若不是，只检查**直属子目录**中带 `.git` 的仓库。不递归扫描，不跟随目录符号链接；最多显示 100 个仓库。单仓库工作区（工作区根目录就是仓库）同样可用。
- **每仓库独立状态**：显示各自名称、分支、detached/unborn 状态、上游名、领先/落后数量、改动文件总数，以及已暂存、未暂存、未跟踪、冲突四类数量；读取失败的仓库在自身卡片中显示错误，不影响其他仓库。
- **改动列表与差异**：按冲突 / 已暂存 / 未暂存 / 未跟踪分组；同一文件同时有暂存和未暂存改动时，两组分别显示且 diff 各自独立。支持查看工作树 diff、暂存区 diff、未跟踪文本全文、重命名来源；二进制、大文件、符号链接、空文件显示明确提示而不输出不可用内容。
- **逐文件暂存操作**：已暂存文件可「取消暂存」；未暂存与未跟踪文件可「暂存」；冲突文件可「标记已解决」；另提供「暂存全部」「取消暂存全部」。
- **每仓库独立提交**：独立提交草稿与显式「提交已暂存更改」按钮。提交只针对当前仓库的已暂存内容；界面明确显示将提交的文件数，不包含其他仓库或未暂存改动。提交前校验 HEAD 与**已暂存快照**，外部工具在界面确认后修改暂存区会被拒绝并要求刷新重确认。
- **工作流与并发保护**：检测到的合并、变基、`git am`、cherry-pick、revert、bisect、sequencer 以及未解决冲突会锁定提交并显示原因。每个 canonical repository/index 有独立写锁；同一仓库的并行写操作（包括通过另一个 DSH 工作区别名访问同一目录）返回 `REPO_BUSY`，重复提交不会产生第二个提交。
- **Git Log（首批 IDEA 风格增强）**：按拓扑顺序读取最近 80 个提交（含有截断提示），显示分支/标签关系、提交图泳道、引用徽标、作者与时间；选中提交后显示完整提交信息、父提交、变更文件列表，并可逐文件查看提交 diff。合并提交按第一父提交显示差异，并在界面中说明。
- **分支查看（只读）**：显示本地分支、当前分支、上游及领先/落后/上游已删除状态，远程分支与标签；可独立刷新。首版不提供切换、创建或删除分支。

### 界面截图（隔离 DSH 0.3.0-rc.3 实测）

| 提交历史、提交图与选中提交 diff | 分支与标签查看 |
| --- | --- |
| ![提交历史](docs/verification-log.png) | ![分支](docs/verification-branches.png) |

| 系统深色主题 | 700px 窄窗口 |
| --- | --- |
| ![深色主题](docs/verification-dark.png) | ![窄窗口](docs/verification-narrow.png) |

截图来自临时 DSH profile + 临时测试仓库，不含真实业务源码或真实 diff。

## 安装与使用

环境要求：DSH `0.3.0-rc.3`（`engines.dsh: ^0.3.0-rc.3`）、Node.js >= 20、本机可用的 `git`（从 Host 的 `PATH` 及常见安装位置查找）。无构建步骤、无运行时 npm 依赖、无安装脚本。

在需要启用插件的目标 DSH profile 中安装本地包目录（将 `<profile>` 换成目标 profile，将 `/path/to/dsh-plugin-git-mosaic` 换成本地仓库路径）：

```sh
dsh plugin --profile <profile> add /path/to/dsh-plugin-git-mosaic
```

该命令把本地目录加入 profile 的依赖，并把 `dsh-plugin-git-mosaic` 自动加入 `dsh.profile.bundles`。也可以通过 DSH 的插件管理入口添加此本地目录。**建议先在隔离或测试 profile 中验证，再安装到日常使用环境。**

启动或刷新 DSH 后：

1. 点击侧边栏「Git 工作台」。
2. 在「DSH 工作区」选择框选择已注册的工作区。
3. 有改动的仓库卡片会自动展开；也可以单独展开/收起任意卡片，或使用「展开全部」「收起全部」「过滤」和「刷新」。
4. 在「更改」中点击文件行查看 diff，使用行右侧按钮暂存/取消暂存，填写本仓库提交信息后点击「提交已暂存更改」。
5. 切换到「提交历史」查看提交图、选择提交并查看变更文件 diff；切换到「分支」查看只读分支和标签信息。

## 安全与权限边界

- **路径只由 Host 解析**：浏览器只发送 `workspaceId`、不透明 `repoId`、分组、Host 生成的文件 key 与完整 commit id；没有任何 `cwd`、文件系统路径、可执行文件、环境变量或 Git 参数字段。Host 用 `workspaceRegistry.get(workspaceId)` 校验已注册工作区，并核对当前 `realpath` 仍等于注册时的 canonical 路径。
- **连接与认证**：Host 通过 `ctx.connection.fetch.register` 注册精确路由 `/api/gitMosaic`（`POST`，`buffered`），只接受 DSH Connection 已认证的 **owner Peer**，并继承 DSH 的 loopback Host/Origin 信任围栏。客户端由 DSH 插件清单作为原生 `./client` bundle 加载；所有调用都经同一来源的本地 API，不向外部模型发送源码或 diff。
- **严格请求校验**：每个 action 有独立字段/类型白名单，拒绝额外字段、错误 Content-Type、非法 JSON、超长请求和非法 ID；请求体上限 64 KiB。API 动作只有固定集合：`scan`、`stageFile`、`unstageFile`、`stageAll`、`unstageAll`、`commit`、`diff`、`log`、`branches`、`commitDetail`、`commitDiff`。
- **受限 Git 子进程**：使用 host 解析的 Git 可执行文件和固定参数数组，`spawn` 无 Shell；始终传全局 `--literal-pathspecs`，路径作为独立参数放在 `--` 后。每次先校验仓库身份，再用 `--git-dir=` 与 `--work-tree=` 固定目标，避免 `.git` 链接在命令途中把操作重定向。环境变量清除 `GIT_DIR`、`GIT_WORK_TREE`、`GIT_INDEX_FILE`、`GIT_CONFIG_COUNT`、外部 diff/编辑器/分页器等继承项，设置 `GIT_CEILING_DIRECTORIES`、`GIT_TERMINAL_PROMPT=0`、`LC_ALL=C`。
- **只读加固**：所有只读 Git 命令带 `-c core.fsmonitor=false`；所有 diff 命令带 `--no-ext-diff --no-textconv`；`GIT_OPTIONAL_LOCKS=0` 用于只读调用。真实测试确认配置了 `core.fsmonitor` 钩子时只读 status 不会触发该钩子。
- **并发、超时与输出限制**：一个 Host 服务共享并发上限 4 的 FIFO 信号量；状态/历史/diff 单次超时 8 秒、写操作 30 秒；状态输出上限 2 MiB、diff 384 KiB、未跟踪文本 256 KiB、历史输出 1 MiB。超时、取消或输出超限时向 Git 所在进程组发送 `SIGKILL`，**等待子进程退出完成后才释放信号量**，防止反复取消突破并发上限。
- **仓库身份校验**：`.git` 为真实目录时直接校验；`.git` 文件仅在它是正常 linked worktree 指针时接受：要求 `commondir`、`<commondir>/worktrees/<id>` 位置、`gitdir` 回链都指向当前 worktree，并核验 `git rev-parse --show-toplevel --absolute-git-dir` 的 canonical 结果。指向其他仓库 Git dir 的伪造 `.git` 文件、符号链接 `.git`、submodule/非标准 gitfile 均安全拒绝并在该卡片显示 `UNTRUSTED_GITDIR`。
- **写入保护**：暂存只接受 Host 当前重新计算的 porcelain 条目 key；提交要求非空信息，并核对工作流状态、冲突数、HEAD、以及包含所有 staged 条目 status/mode/blob id/rename 来源的 `stagedSnapshot`。写锁按 canonical working tree + Git dir + index 隔离；同一仓库别名共享锁。提交正文通过 stdin 以 `--cleanup=verbatim` 传入，不进入 Shell 或命令行。
- **文件读取边界**：未跟踪文本只读取通过仓库内逐级无符号链接检查、`O_NOFOLLOW` 打开的普通文件；遇到符号链接拒绝读取目标。未跟踪文本会做 NUL 与 UTF-8 检测，二进制或超限文件仅返回提示。路径访问不会越过已校验的仓库目录。

## 代码结构

| 文件 | 作用 |
| --- | --- |
| `host.js` | DSH Host 入口：注入 `workspaceRegistry`、`connection`，注册 `/api/gitMosaic` |
| `client.js` | DSH Client 原生扩展：注册 `main` 与 `sidebar.panellist`，React 卡片工作台、差异、Log、分支视图与内联主题样式 |
| `lib/api.js` | 严格请求 schema、JSON/Content-Type/大小校验、错误映射 |
| `lib/porcelain.js` | `git status --porcelain=v2 -z`、提交日志、引用、name-status、提交详情的 NUL 解析与字段校验 |
| `lib/runner.js` | Git 可执行文件查找、环境清理、固定参数、字面 pathspec、只读/fsmonitor 选项、信号量与进程组终止 |
| `lib/git-service.js` | 工作区/仓库发现、身份验证、状态缓存、diff、stage/unstage、提交快照、写锁、log/branches/commit 服务 |
| `lib/errors.js` | 可跨 API 边界的安全 typed error |
| `git-mosaic.yml` | bundle patch：插入 `id: git-mosaic` 的 Host 行 |
| `package.json` | DSH bundle/client 清单、导出、`files`、`private: true`、版本与 engines |
| `locale/{en,zh}.json` | 插件管理器的本地化标题与说明 |
| `icon.svg` | 原创 36×36 SVG 图标（三张仓库卡片与分支节点，无脚本/文字/背景贴图） |
| `docs/verification-*.png` | 隔离 DSH 验证截图 |
| `test/*.test.js` | 核心、Runner、API、Client 静态与清单测试 |

## 验证记录

以下均在本机 macOS 上以 DSH `0.3.0-rc.3`、Git `2.54.0`、Node `v20.19.5` 执行。所有 Git 写测试都使用 `mkdtemp` 临时仓库并在结束后清理；未对真实业务仓库执行写操作。

### 自动化测试

```sh
npm test
npm run check
```

`npm test` 覆盖并通过：

- porcelain v2 NUL 状态：混合 staged+unstaged、rename 原始路径、冲突、带空格/换行/冒号/glob magic 的文件名；未知或字段畸形记录拒绝；unborn/detached 分支。
- 真实临时仓库的**双仓库提交隔离**：alpha 只提交选定的暂存文件，未选中的未暂存文件仍在工作树；beta 的 HEAD、提交内容和暂存区保持不变；delta/gamma 不参与提交。
- stale HEAD 与 stale staged snapshot 拒绝、刷新重确认后只提交新确认内容；合并冲突时提交锁定，完成 Git 合并后才解除。
- 重复/并行写拒绝（同一仓库和第二个工作区别名共享锁）；互斥名与错组操作拒绝。
- 不信任 `.git` 文件与符号链接 `.git` 拒绝；真实 linked worktree 可读取、暂存并通过插件提交。
- 多提交 Git Log：NUL 终止格式、4 个提交、分支/轻量标签/附注标签映射、合并提交详情与第一父提交 diff、根提交详情/diff、错误 commit 拒绝。
- Runner：参数顺序含 `--literal-pathspecs`、固定 `--git-dir/--work-tree`、`-c core.fsmonitor=false`；真实仓库配置 fsmonitor 钩子时不触发；真实 diff 调用均含 `--no-ext-diff --no-textconv`；超时/取消/输出超限会终止孙进程、等待退出并释放容量；并发不超过上限 2。
- API：方法/媒体类型/未知 action/额外 `cwd` 等字段/非法 ID/缺少快照/超长请求拒绝；有效扫描、错误映射与 Host 路由注册。
- 客户端：原生 `main` 与 `sidebar.panellist` 注册、`zh`/`en` 词条键完全一致、所有字面翻译键存在、CSS 不含硬编码 hex/rgb/hsl 颜色且仅使用 DSH 主题 token；图标与私有清单资源校验。

> 测试数量以 `npm test` 最终输出为准（本文件编写时共 25 个顶层测试）。

### 真实父工作区只读发现验收

对一个非 Git 的真实父工作区执行只读 `scan(fresh: true)`：**发现 9 个仓库，无错误**。

通用复现（在本项目根目录运行，将 `/path/to/parent-workspace` 替换为任意包含直属 Git 仓库的非 Git 父目录；只输出数量、名称与错误数）：

```sh
node --input-type=module -e '
import { realpath } from "node:fs/promises"
import { createGitMosaicService } from "./lib/git-service.js"
const path = await realpath("/path/to/parent-workspace")
const workspace = { id: "readonly-check", title: "readonly-check", path }
const service = createGitMosaicService({
  workspaceRegistry: { get: (id) => id === workspace.id ? workspace : undefined },
})
const result = await service.scan(workspace.id, { fresh: true })
console.log(JSON.stringify({
  repositoryCount: result.repositories.length,
  truncated: result.truncated,
  errors: result.repositories.filter((repo) => repo.error != null).length,
  names: result.repositories.map((repo) => repo.name),
}))
'
```

### 隔离 DSH 实际插槽与端到端界面验证

本次验证使用临时 `DSH_HOME` 初始化临时 `web` profile，通过官方 `dsh plugin --profile gm-web add <本目录>` 安装本地 bundle，再用 `--no-open --port 0` 启动 loopback DSH Web；用临时测试工作区（4 个直属临时仓库）和无头 Chrome 驱动真实页面。验证过程没有启动新的 agent 会话，没有发送模型请求，也没有使用日常 DSH profile 或生产状态：

- 侧边栏出现原生可点击的「Git 工作台」，点击后经 `main` 插槽打开；页面显示 4 个仓库、3 个有改动卡片，**3 个有改动卡片同时展开**，无控制台错误。
- 过滤 `beta` 只显示 beta 卡片，清除后恢复 4 张；「展开全部 / 收起全部」可用。
- alpha 的 `tracked.txt` 在已暂存组与未暂存组的 diff 分别包含各自改动、互不混淆；未跟踪文本以新增行展示；二进制文件仅显示友好提示。
- 在 UI 中暂存 beta 的 `todo-beta.txt`、填写草稿并点击提交：beta HEAD 生成新提交，提交只含 `todo-beta.txt`，未暂存的 `beta.txt` 保持原样；alpha 与 delta 未受影响。
- 在 UI 中为 alpha 填写独立草稿并提交：alpha 新提交只含 `tracked.txt` 与 `renamed file.txt`，`HEAD:tracked.txt` 只有已暂存内容，工作树中的未暂存行和未跟踪文件仍保留；beta、delta、gamma HEAD 不变。
- 打开 alpha「提交历史」：显示 5 个提交、提交图 SVG、`HEAD → main`、`feature`、`tag: v0.1`、`tag: v0.2`；选择合并提交后出现第一父提交说明、`feature.txt` 变更文件与对应 diff；刷新历史可用。
- 打开 alpha「分支」：显示 `main` 当前、`feature`、标签 `v0.1`/`v0.2`、无远程分支提示以及只读说明。
- 系统深色主题（`color-scheme: dark`）下正常；700px 视口下页面和滚动容器无横向溢出（`scrollWidth <= clientWidth`）；窄屏下提交按钮铺满、文件路径可换行。
- 用安装后的隔离 bundle 再次启动，确认官方安装后的包文件清单、bundle patch 与原生入口均生效。

测试截图保存于 [`docs/`](docs/)，对应临时测试仓库状态，不是真实业务仓库。

## 当前缺口与已知限制

- **首版刻意不包含高级写操作**：无 push/fetch/pull、无分支切换/创建/删除、无 tag 写操作、无 cherry-pick/revert/reset/rebase/stash、无 hunk/行级暂存、无 amend 或签名控制。分支查看只读。
- **冲突**：检测并显示冲突、阻止提交、允许在外部解决后通过「标记已解决」暂存；不提供内置冲突编辑器或自动冲突解决。未完成合并/变基等工作流期间提交始终锁定。
- **发现范围**：非 Git 父工作区只发现直属子目录仓库；不会递归查找更深层仓库，也不把嵌套在根 Git 仓库下的子仓库单独列出。最多 100 个；目录符号链接被忽略；非标准 `.git` 文件（如 submodule 或手工 gitdir）会被拒绝而不是猜测处理；已验证的正常 linked worktree 除外。
- **差异显示**：文件级 diff，非并排视图；合并提交按第一父提交比较；单次差异最多 384 KiB、未跟踪文件 256 KiB、日志最近 80 条、界面单次最多渲染 2000 行，超出会给出提示而不加载。非 UTF-8 文件名/文本在浏览器中的显示可能不完整；极端大仓库可能触发 8 秒读取超时并在卡片中单独报错。
- **平台**：本机 macOS 全部验证通过；Windows 的进程组终止/路径大小写行为未在 Windows 实机验证（代码有平台分支）。Git 钩子仍按仓库的 Git 配置运行；钩子拒绝或超时会显示提交失败，不绕过用户钩子。
- **验证边界**：仅在隔离 DSH Web + Chrome 中完成插件验证，未在真实桌面 Electron 进程内做端到端验证；真实业务父工作区只进行了 Host 只读发现验收，未将其源码或差异载入 UI，也未对其执行写操作。
- **状态缓存**：只读状态有 750 ms 短缓存以降低连续读取开销；点击「刷新」会绕过缓存。写操作后使用最新状态并清理相关差异/历史缓存。

## 许可证

MIT（见 `LICENSE`）。后续高级写操作和功能扩展需在首版审查后再安排。
