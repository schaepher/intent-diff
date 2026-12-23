# 里程碑与验收证据

设计基线：[`design.md`](design.md)。实现约定与偏差：[`../README.md`](../README.md)。

验证入口：

```bash
bash scripts/verify.sh    # build + vet + gofmt + go test ./...
make demo                 # 端到端 fill → validate → render（临时 git 仓库）
make ui-check             # 浏览器自检（playwright）
bash scripts/check-file-size.sh
```

## M1 schema + validate（链条重放 + 结构化错误）

| 验收项 | 证据 |
|---|---|
| 数据结构/JSON Schema/版本检查 | `internal/schema`；`intent-review schema` 输出合法 JSON（`TestSchemaJSONValid`） |
| major 不匹配拒绝、minor 忽略未知字段 | `TestCheckVersion`、`TestCLIUnsupportedSchemaVersion`（退出码 3） |
| 重放校验（context/del 逐行比对） | `internal/validate`；`TestRunOK`、`TestRunContextMismatch` |
| 最终状态等于 head | `TestRunFinalStateMismatch`、`TestRunDeclaredRenamePasses` |
| 遗漏变更（整文件漏拆/未声明重命名） | `TestRunUncoveredFile`、`TestRunUndeclaredRenameCaught`（`FINAL_STATE_MISMATCH`） |
| 链间隔离 + 链级 base 覆盖 | `TestRunChainIsolation`、`TestRunChainBaseCommitOverride` |
| 同文件多 change 行号过期 | `TestRunSameFileStaleLineNumber` |
| 缺业务解释 / 重复 id / 非法行类型 | `TestCheckStructureMissingExplanation`、`TestCheckStructureDuplicateIDs`、`TestCheckStructureInvalidLineType` |
| 错误定位（chain/intent/change/file/line/expected/actual/hint） | `TestRunContextMismatch`、`TestFormatHuman`、`TestJSONShape` |
| 人类输出 stderr / JSON stdout、退出码 0/1/2/3 | `TestCLIHumanDiagnostics`、`TestExitCode` |

## M2 fill（patch 解析、逐意图状态重放、行号回填）

| 验收项 | 证据 |
|---|---|
| hunk 解析（单 hunk、忽略文件头、空 context 行、无换行标记） | `internal/diffpatch` 全部测试 |
| 多 hunk / 行数不符报 `PATCH_PARSE_ERROR` | `TestParseRejectsMultipleHunks`、`TestParseRejectsCountMismatch`、`TestRunMultipleHunksRejected` |
| patch → lines/old_start/new_start，并推进状态 | `TestRunFillsLines`、`TestRunNewFileAndDeleted` |
| 幂等（重复 fill 字节一致） | `TestRunIdempotent` |
| 上下文不匹配报 `PATCH_CONTEXT_MISMATCH` | `TestRunPatchContextMismatch` |
| 唯一上下文回退（warning 级，不猜测多义） | `TestRunRelocatesUniqueContext` |
| 保留未知字段、删除 patch | `TestRunPreservesUnknownFields`、`TestRunFillsLines` |
| validate 拒绝 patch-only（提示先 fill） | `TestRunUnfilledPatchHint`、`TestCLIValidateRequiresLines` |
| CLI 全流程（flag 交错、退出码） | `cmd/intent-review`：`TestCLIFillValidateRenderFlow` |

## M3 render 基础（菜单/状态机/两列 diff/sticky/深链）

| 验收项 | 证据 |
|---|---|
| 单 HTML 自包含（无 http/fetch/import、内联 CSS/JS） | `TestBuildProducesSelfContainedHTML`、`TestCLIRender` 断言 |
| 所有链/意图预渲染，只改显隐 | `TestBuildProducesSelfContainedHTML`（inactive chain `hidden`）、`ui-check` |
| 两列 diff 对齐与行号（del/add 配对、短侧补空） | `TestAlignRows`、`TestAlignRowsPureInsert`、`TestAlignRowsNewFile` |
| 业务解释强制渲染（缺失红色警告块） | `TestBuildEscapesUserContent`、模板 `.explain-missing` |
| sticky 状态机 + 滚动常驻 | `ui-check`（`position: sticky` 且滚动后 `top=0`） |
| 点击/方向键/hash/后退切换 | `ui-check`（点击、ArrowRight、深链） |
| 深链 `#chain/intent/change`（change 1 基） | `TestBuildDeepLinkAnchors`、`ui-check` 深链用例 |
| 重命名/新增/删除/二进制标记 | `TestBuildRenameAndBinaryTags` |
| 大链标题/数量/当前意图提示 | `ui-check` + 模板渲染断言 |

## M4 高亮、context 折叠、警告上浮、移动端、大评审降级

| 验收项 | 证据 |
|---|---|
| chroma 高亮；跨行注释状态保持；未知降级纯文本 | `TestLinesGo`、`TestLinesUnknownLexerFallsBack`、`TestBuildHighlightFallbackWarning` |
| 关闭高亮 `--no-highlight` 且不产生误报警告 | `TestBuildDisableHighlight` |
| 保留紧邻变更的 3 行（前置末尾/后置开头/中间两侧）、超过 6 行折叠、前端展开/收起 | `ui-check`（折叠按钮、隐藏行数、展开后按钮文案） |
| 校验诊断上浮到节点（`has-warning` + ⚠ + 列表） | `TestBuildWarningsFloatToIntent` |
| 移动端汉堡抽屉 + 当前节点才展开标签 | `ui-check`（抽屉开合、`node-label` display） |
| 大评审（> `--max-lines`）`<details>` 折叠 + 徽标 | `TestBuildLargeMode`、`TestBuildLargeModeWarning`、`ui-check` |
| 性能（本机实测） | 4100 行 / 100 意图：render 0.38s、峰值 RSS 22MB、HTML 1.8MB；200 文件重放：validate 0.76s |

## M5 Skill 文档、四种 agent 适配、端到端 demo

| 验收项 | 证据 |
|---|---|
| 通用流程 + schema 示例 + 错误重试 + 反模式 | `skills/intent-review/SKILL.md` |
| Claude Code / Codex / Pi / DeepSeek 适配 | `docs/agents.md` |
| 端到端 demo（两提交 fixture + 骨架 JSON） | `examples/demo/run.sh` → `.tmp/demo/out/{review.filled.json,validate.json,review.html}` |
| demo 的 validate `ok: true` | `bash examples/demo/run.sh` 输出 `{"ok": true, "errors": []}` |

## M6 文件过滤（排除列表）

| 验收项 | 证据 |
|---|---|
| 内置排除 `*_test.go`（任意深度） | `TestDefaultExcludesTestFilesAtAnyDepth`、`TestRunCoverageSkipsDefaultExcludedTestFile` |
| 内置排除 vendor/node_modules | `TestDefaultExcludesVendorAndNodeModules` |
| 模式语义（basename/锚定/`**`/`?`/字符集/结尾 `/`） | `TestPatternSemantics`、`TestWindowsSeparatorsAreNormalized` |
| 只影响覆盖检查，不放过已声明 change | `TestRunFilterDoesNotSkipReplayOfExcludedFile` |
| 配置文件增删（`.intent-review.json` / `--config`） | `TestLoadExplicitConfig`、`TestLoadDiscoversConfigInDir`、`TestCLIValidateConfigExclude` |
| CLI 重复 `--exclude`、`--unexclude` 恢复内置项 | `TestCLIExcludeFlagRepeatable`、`TestCLIUnexcludeFlagRestoresCoverage` |
| 配置未知字段/非法 JSON → 退出码 2 | `TestLoadRejectsUnknownFieldAndBadJSON`、`TestCLIInvalidConfigFails` |
| render 附带校验同样过滤；无 `--repo` 不读配置 | `TestCLIRenderUsesFilter` |
| 配置覆盖优先级（默认 → 配置 → CLI，删除优先） | `TestResolveAppliesExcludeThenUnexclude`、`TestResolveEmptyConfigKeepsDefaults` |

## M7 跨仓项目、展示顺序、源码跳转、更新反馈

| 验收项 | 证据 |
|---|---|
| 多仓组织为一个项目（repos + change.repo，逐仓 base/head） | `TestRunMultiRepoOK`、`TestCLIMultiRepoFillValidateRender`（跨仓 fill→validate→render） |
| 逐仓覆盖检查（未覆盖文件带 repo 定位） | `TestRunMultiRepoCoverageIsPerRepo`、`TestRunMultiRepoFilterAppliesToAllRepos` |
| 多仓结构校验（id 唯一、必须声明 repo、path 相对、逐仓 base） | `TestCheckStructureMultiRepo`、`TestCheckStructureRepoIDsAndBases`、`TestCheckStructureChainBaseCommits` |
| 文档内统一 file_filter（跨仓共用，本次列表 *.md/*_test.go/*.pb.go/*.test.tsx/go.mod/go.sum） | `TestCLIDocFileFilter`、`TestRunMultiRepoFilterAppliesToAllRepos` |
| 展示顺序与重放顺序分离（display_order / display_group） | `TestBuildOrdersChangesByDisplayOrder`、`TestCheckStructureDisplayOrder` |
| 跨仓仓库标签 + vscode://file 链接 + 独立源码根 | `TestBuildMultiRepoLabelsAndVSCodeLinks`、`TestFileLinkEscapesAndSkipsEmptyRoot`、`TestResolveSourceRootsDefaults/Overrides/Errors`、`TestCLIMultiRepoFillValidateRender` |
| 更新反馈（文件顺序/函数分组/解释内容） | `internal/revdiff` 测试、`TestCLIDiffReportsIntentChanges`、watch 输出 |
| 评审产物独立于业务提交 | README「评审产物不入库」、`.gitignore` 的 `.intent-review/` |

### 复现记录（跨仓实测，2026-11-02）

临时项目根下 web / api 两个仓库；文档 `repos[]` + `file_filter`（本次使用的 6 条规则）；
三个 change 的 `display_order` 为 10/20/30，声明顺序为 page.ts、Helper、Handler：

```text
$ intent-review fill review.json --repo "$P" -o filled.json
fill: ok → filled.json（1 条链，1 个意图，0 个警告）
$ intent-review validate filled.json --repo "$P"
validate: ok（1 条链，1 个意图，排除 8 项）
$ intent-review render filled.json -o review.html --repo "$P" --source-root "web=$P/web"
render: ok → review.html（1 条链，1 个意图，6 行 diff）

页面顺序：page.ts → handler.go(Handler) → handler.go(Helper)
链接：vscode://file/$P/web/page.ts:1、vscode://file/$P/api/handler.go:5、…/handler.go:3
标签：页面入口 / 主流程 / 辅助函数
覆盖：page.test.tsx、handler_test.go、api.pb.go、go.mod 均按过滤跳过

$ intent-review diff filled.json revision.json
意图 [chain-checkout] intent-001 修改（…）: 文件顺序、函数分组、解释内容
```

## M8 统一 build 入口、评审范围面板、稳定标识、分组/引用

| 验收项 | 证据 |
|---|---|
| `build` = fill→validate→render，产物固定、校验失败仍更新页面 | `TestCLIBuildArtifactsScopeAndSummary`、`TestCLIBuildWritesPageOnValidationFailure`、`TestCLIBuildRequiresRepo` |
| 页面展示评审范围（规则 + 跳过文件 + 命中规则） | `TestBuildShowsReviewScope`、`TestBuildHidesScopeWhenNoRules`、`TestRunReportsExcludedPathsAndRules`、`TestMatchReasonReturnsHitPattern` |
| 项目级过滤固化（文档 file_filter 由 build 每次读取） | `TestCLIBuildArtifactsScopeAndSummary`（新增测试文件后仍被排除） |
| 稳定 change id + revdiff 优先按 id 匹配 | `TestCheckStructureChangeIDAndReferences`、`TestCompareUsesStableChangeIDs` |
| 分组标题/分组说明/按调用链解释 | `TestBuildGroupHeadersAndNotes`、`TestBuildOrdersChangesByDisplayOrder` |
| 调用处引用后续实现（change / 分组 / 缺失引用） | `TestBuildResolvesReferences` |
| 源码跳转边界（删除文件、文件不存在、精确行号） | `TestBuildSourceLinksEdgeCases`、`TestFileLinkEscapesAndSkipsEmptyRoot` |
| 更新摘要区分维度并带 change id | `TestCompareUsesStableChangeIDs`、`TestCLIBuildArtifactsScopeAndSummary`、`TestCLIDiffReportsIntentChanges` |
| `clean` 只删产物目录（白名单防误删） | `TestCLIBuildArtifactsScopeAndSummary`（`--out-dir <项目根>` 被拒绝） |

### 复现记录（build 实测，2026-11-02）

```text
$ intent-review build review2.json --repo "$P" --out-dir .intent-review
build: 评审范围：排除 8 条规则，跳过 4 个文件
build: 首次生成，共 1 个意图
build: ok → .intent-review/review.html（1 条链，1 个意图，6 行 diff）
build: 产物已写入 .intent-review（该目录已 gitignore，勿提交）

$ intent-review build review2.json --repo "$P" --out-dir .intent-review   # 只改 ch-002 的解释
build: 本次更新影响 1 个意图
意图 [chain-checkout] intent-001 修改（…）: 解释内容
  变更项: ch-002(解释内容)

$ grep -o 'scope-file">[^<]*' .intent-review/review.html
web:go.mod / web:page.test.tsx / api:api.pb.go / api:handler_test.go
$ grep -o 'ref-link" href="[^"]*">[^<]*' .intent-review/review.html
ref-link" href="#change-c0-i0-ch2">api:handler.go @ Helper 返回值

$ intent-review clean --out-dir .intent-review
clean: 已删除 .intent-review（评审产物不会进入业务提交）
```

## M9 源码链接路径范围、特殊文件名转义、浏览器点击验证

| 验收项 | 证据 |
|---|---|
| 拒绝绝对路径与越界路径（schema 阶段） | `TestCleanRelPath`、`TestCheckStructureRejectsUnsafeFilePaths` |
| 链接限制在源码根内并转绝对路径 | `TestFileLinkStaysInsideSourceRoot`（`/etc/passwd`、`../x`、`a/../../b`、`C:/win.go` 均无链接） |
| 特殊文件名 URI 编码（中文/空格/`#`/`?`/引号/尖括号） | `TestFileLinkEncodesSpecialCharacters` |
| 页面 HTML 转义（不注入属性/脚本） | `TestBuildEscapesSpecialFileNames` |
| `--source-root` 覆盖 `--repo`（不打开重放快照） | `TestCLIRenderSourceRootOverridesRepoAnyOrder`、`TestCLIMultiRepoSourceRootBeforeInput` |
| flag 在文件名前后都可解析 | 同上（两种顺序各跑一次） |
| 浏览器链接点击（捕获目标、不启动编辑器） | `scripts/ui-check.mjs`：`文件链接使用 vscode://file/`、`点击捕获 vscode:// 目标地址`、`点击不跳转页面（不启动编辑器）`、行号链接断言 |
| 本机 Chrome 可选 | `PLAYWRIGHT_CHANNEL=chrome make ui-check`（未安装时退出 2 并提示） |

### 复现记录（2026-11-02）

```text
$ node scripts/ui-check.mjs .tmp/demo/out/review.html
ui-check: ok (.tmp/demo/out/review.html)
  # 新增断言：vscode://file/ 协议、中文/空格/#/? 编码、点击捕获目标、页面不跳转

$ PLAYWRIGHT_CHANNEL=chrome node scripts/ui-check.mjs .tmp/demo/out/review.html
启动浏览器失败（PLAYWRIGHT_CHANNEL=chrome）: Chromium distribution 'chrome' is not found at /opt/google/chrome/chrome
Run "npx playwright install chrome"
可设置 PLAYWRIGHT_CHANNEL=chrome 或 msedge 复用本机浏览器；不设置则使用 Playwright 自带浏览器。
exit=2

$ go test ./...        # 含 TestFileLinkStaysInsideSourceRoot / TestCleanRelPath / 转义与 CLI 顺序用例
```

## M10 全局意图树（允许分叉）

| 验收项 | 证据 |
|---|---|
| parent 解析：同链/跨链/全局唯一 id | `TestCheckIntentTreeValid`、`TestCheckIntentTreeMissingAmbiguousSelf` |
| 缺失/重名/自引用/成环报 `SCHEMA_INVALID` | `TestCheckIntentTreeMissingAmbiguousSelf`、`TestCheckIntentTreeCycle`、`TestCheckStructureIncludesTreeErrors` |
| 树结构渲染：自上而下布局/根/分支/跨链/孤儿/隐藏初始态/深链 | `TestBuildIntentTreeStructure`、`TestBuildIntentTreeOrphanNodes`、`TestTreeHrefEscapesIDs` |
| 树入口与跳转（点击树、节点跳链、`#tree` 深链） | `make ui-check`：`点击树入口显示全局意图树`、`树视图写入 #tree`、`树节点跳转到对应链意图`、`深链 #tree 直接打开意图树` |
| 树不参与重放 | 契约：重放仍按 `changes` 数组；`TestCheckIntentTreeValid` 的文档可正常 fill/validate |
| 默认生成树结构（不写 parent 也线性成树；显式父节点分叉） | `TestBuildImplicitLinearTree`、`TestBuildImplicitAndExplicitBranch`；SKILL 硬性约束 13 + 流程步骤 2 |
| 顶部固定项目根节点（meta.title 收拢多链/多根） | `TestBuildIntentTreeStructure`（data-tree-synthetic / 统计行）、ui-check `固定根节点在最顶部` |
| 宽意图树（横向数十节点）：按实际宽度展开、横向滚动、鼠标拖动画布平移、初始居中根节点 | `TestBuildIntentTreeStructure`（data-tree-canvas / 拖动提示）、ui-check `宽意图树横向可滚动`、`意图节点按实际宽度渲染（不被挤压）`、`宽树最左侧节点可达（无左侧裁切）`、`宽树初始视图居中显示项目根节点`、`拖动意图树画布可横向平移`、`拖动后松手不误触节点跳转`、`拖动后正常点击节点仍可跳转` |
| demo 展示跨链分支 | `examples/demo/review.json` 的 parent：intent-002→001、003→002、audit-001→002 |

### 复现记录（2026-11-02）

```text
$ bash examples/demo/run.sh
fill: ok（2 条链，4 个意图）
validate: {"ok": true, ...}

$ make ui-check
ui-check: ok (.tmp/demo/out/review.html)
  # 新增：全局意图树入口、树视图隐藏初始态、点击显示树（#tree）、
  #       树节点跳转到 c1/i2、#tree 深链直达
```

## 复现记录（2026-10-29，本机）

```text
$ bash scripts/verify.sh
== go build ==
== go vet ==
== gofmt ==
== go test ==
ok  intent-review/cmd/intent-review
ok  intent-review/internal/{diffpatch,fill,highlight,render,replay,report,schema,validate}
verify: ok

$ go test -race ./...        # 全绿（同上包列表）
$ bash examples/demo/run.sh  # fill ok / validate ok:true / render ok
$ node scripts/ui-check.mjs  # ui-check: ok
$ bash scripts/check-file-size.sh  # ok (limit=300)

# 文件过滤实测（临时仓库：改 a.txt + 新增 a_test.go + docs/g.md，只覆盖 a.txt）
$ intent-review validate review.json --repo .            # 仅 docs/g.md 报未覆盖，exit 1（测试文件已排除）
$ intent-review validate review.json --repo . --exclude 'docs/**'   # ok，exit 0
$ intent-review validate review.json --repo . --exclude 'docs/**' --unexclude '*_test.go'  # a_test.go 重新报未覆盖，exit 1
$ printf '{"file_filter":{"exclude":["docs/**"]}}' > .intent-review.json \
  && intent-review validate review.json --repo .          # ok（file filter: 已加载…）
```

注：`go build ./...` 也会编译 `examples/demo/files/{base,head}` 两个 fixture 包，
保证 demo 源码本身是合法 Go（head 是完整最终态）。
