# ADR-0058: 编辑器三模式与内容模型扩展

## Status

Accepted

## Context

编辑器当前是"毛坯房"：

- 编辑面（`apps/web/src/features/editor/index.tsx` + `@dom/editor-core`，ADR-0050 的裸 ProseMirror）没有 keymap / input rules / undo，打字只产生普通段落；工具栏只有加粗/斜体/代码，无标题、列表、引用等结构操作。
- "源码"切换实际是纯文本投影（`toText`），不是 Markdown；
- 编辑容器（`.editor-doc-paper` 卡片 + 固定顶部栏）在笔记本屏幕上的可视编辑区只有几行，容器未随视口适配。

用户要求（最后一轮优化）：更现代的内容支持，例如 Obsidian 的阅读 / 编辑模式，并适配容器尺寸。经方案确认，用户选择 **B：内容模型也现代化**（在视图现代化之上新增块类型）。

架构约束：正文 Source of Truth 仍是单个 `Y.Doc + Y.XmlFragment("prosemirror")`（Constitution §4/§8/§61；arch 02）；节点模型在两端镜像——`packages/ts/editor-core`（客户端）与 `services/realtime/src/persistence/resource_content.ts`（服务端 Yjs↔节点）；跨模块机器契约必须经过 `contracts/` registry（Constitution §64）。arch 02 §6 已经把 `codeBlock / blockquote` 等列为带 nodeId 的身份节点，本扩展是"完成既有设计"，不推翻冻结模型。

## Decision

### 1. 三模式（Obsidian 式）

编辑器提供三个可切换模式，模式是纯前端视图状态，不改变正文存储：

- **阅读（Reading）**：从 canonical 节点渲染的只读视图（新 `reading-view` 组件），远端更新实时刷新；
- **编辑（Editing）**：ProseMirror WYSIWYG，补齐 Markdown 快捷输入、撤销/重做、结构工具栏；
- **源码（Source）**：真实 Markdown 语法的只读-可编辑源码（`nodesToMarkdown` / `markdownToNodes` 投影），不支持的语法降级为纯文本、绝不抛错（沿用既有有界子集策略）。

`TextDocument` 新增 `getNodes()` 作为阅读视图与源码投影的数据源；`getText()/setText()` 语义不变（journal / 恢复 / 导入路径不受影响）。

### 2. 内容模型扩展（canonical 节点种类）

新增块类型与标记（两处镜像 + 契约同步改）：

- `blockquote`（inline 子内容）
- `code_block`（`text: string`，可选 `language?: string`）
- `hr`（atom）
- `task_list`（children 为带 `checked?: boolean` 的 paragraph；ProseMirror 侧 `taskList`/`taskItem` 节点）
- mark `link`（`TextNode.href?: string`，仅含 `link` mark 时合法）
- `heading.level` 由 1–3 放宽为 1–6

**表格本轮不做**：表格需要多行/多单元格结构与行列语义（PM + y-prosemirror + 服务端镜像 + 契约四层），复杂度与风险不符合"最后一轮"的交付目标；作为后续扩展点记录（见 Alternatives）。

### 3. 容器布局适配

编辑正文区域填满可用高度、正文内部滚动、宽度响应式：`.editor-doc-paper` 以 `min-height:100%` 撑满 `.editor-canvas-container` 可视高度，正文容器 `flex:1; min-height:0`；顶部工具条/标题固定；collab 提示并入工具栏行；断点 ≤1099px / ≤699px 复核。

## Alternatives

- **仅视图现代化（A 方案）**：不动内容模型，风险最低；但无法表达引用、代码块、任务、链接、H4–H6，阅读/源码模式仍是"毛坯"。用户已确认不选。
- **表格纳入本轮**：跨层成本最高（表结构、选区/拖拽、服务端镜像、契约 $defs 均显著复杂），且本仓库此前无任何表格语义；推迟到内容模型线成熟后单独 ADR 引入，避免最后一轮引入高风险大块。
- **源码模式保持纯文本**：与"Markdown 编辑器"诉求相悖；已选 Markdown 投影。
- **阅读视图用 ProseMirror 只读**：可复用编辑器但带有选区/节点视觉，不符合 Obsidian 阅读视图的干净渲染；已选独立节点渲染组件。
- **CodeMirror 6 做 Markdown 源码**（arch 26 §13 冻结的 Code/ Markdown 编辑器）：本轮未引入新编辑器运行时，源码模式复用现有 textarea + 有界 Markdown 投影，避免二次渲染栈与 y-prosemirror/Y.Text 双源；CodeMirror 列为后续升级点。

## Consequences

- **正面**：编辑器达到现代 Markdown 编辑体验（阅读/编辑/源码三态 + 快捷输入 + 撤销重做 + 结构工具栏）；容器随视口适配；新块类型与 arch 02 §6 身份节点清单一致，为后续评论/AI 定位 nodeId 提供结构。
- **负面 / 风险**：
  1. **跨层同步成本**：任何新块必须同时更新 editor-core、realtime `resource_content.ts`、契约 `$defs` 三处，缺一处即 `RESOURCE_CONTENT_UNAVAILABLE` 或客户端崩溃；测试必须覆盖三处一致。
  2. **混合版本窗口**：新块由新 web/realtime/api 镜像共同发布；旧浏览器缓存 JS 短暂并存，需用户硬刷新；单机部署同批发布可接受。
  3. **有界 Markdown 子集**：源码模式对超出子集的语法按纯文本保留，不做完美保真；有界子集在 `md.ts` 明确。
  4. 阅读视图每次 update 全量解析 fragment（与现 `getText` 同成本），本轮不优化。

## Migration

1. 落库本 ADR（0058）。
2. `@dom/editor-core`：内容模型 + PM schema + markdown 投影 + `getNodes()` + 命令 API + vitest。
3. `services/realtime`：`resource_content.ts` 镜像扩展 + 测试（新块往返、旧 fixture 兼容）。
4. `contracts/`：`open-resource.schema.json` `$defs` 扩展（含 `replace-resource-content` 复用检查），`just contract` 再生成 TS/Python/OpenAPI 类型，必要时刷新兼容基线。
5. `apps/web`：三模式 UI + 阅读视图 + 工具栏 + 源码 Markdown + 布局 CSS + Playwright。
6. 部署：`docker compose build api realtime web` 同批发布，无 DB 迁移（checkpoint 为 jsonb 自由格式）。

## Rollback

回退各阶段提交（editor-core / realtime / contracts+baseline / apps/web / ADR）。旧浏览器会话依赖硬刷新回到旧 bundle；服务器 `docker compose up -d` 换回上一镜像即可，不涉及数据卷或 Schema 变更。