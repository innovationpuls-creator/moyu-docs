/**
 * Browser E2E — 编辑器三模式（ADR-0058）：阅读 / 编辑 / 源码（Markdown）。
 *
 * 覆盖：
 * 1. 编辑模式的 Markdown 快捷输入（`# ` → H1）。
 * 2. Markdown 源码撰写 → 阅读视图渲染全部新块类型（标题/列表/任务/引用/代码/分隔线/链接）。
 * 3. 阅读 ↔ 编辑 快捷键切换（⌘/Ctrl+E）。
 *
 * 依赖：与其余浏览器套件相同的真实 API + Realtime + NATS 环境（playwright.config）。
 */

import { expect, test } from "@playwright/test";

const PASSWORD = "Str0ng#Pass123";

let seed = 0;

function freshEmail(label: string): string {
	seed += 1;
	return `e2e-${label}-${Date.now()}-${String(seed).padStart(2, "0")}@example.com`;
}

async function submitAuthForm(
	page: import("@playwright/test").Page,
	email: string,
	password: string,
): Promise<void> {
	await page.getByTestId("email-input").fill(email);
	await page.getByTestId("password-input").fill(password);
	await page.getByTestId("password-input").press("Enter");
}

async function registerAccount(
	page: import("@playwright/test").Page,
	email: string,
): Promise<void> {
	await page.goto("/register");
	await submitAuthForm(page, email, PASSWORD);
	await expect(page).toHaveURL("/workspace");
}

async function createDocument(
	page: import("@playwright/test").Page,
	name: string,
): Promise<string> {
	const workspaceKey = crypto.randomUUID();
	const workspace = await page.request.post("/v1/workspaces", {
		headers: { "Idempotency-Key": workspaceKey },
		data: { name: `${name} workspace`, idempotencyKey: workspaceKey },
	});
	expect(workspace.status()).toBe(201);
	const workspaceId = (await workspace.json()).workspaceId as string;
	const projectKey = crypto.randomUUID();
	const project = await page.request.post(
		`/v1/workspaces/${workspaceId}/projects`,
		{
			headers: { "Idempotency-Key": projectKey },
			data: {
				workspaceId,
				name: `${name} project`,
				idempotencyKey: projectKey,
			},
		},
	);
	expect(project.status()).toBe(201);
	const projectId = (await project.json()).projectId as string;
	const resourceKey = crypto.randomUUID();
	const resource = await page.request.post("/v1/resources", {
		headers: { "Idempotency-Key": resourceKey },
		data: {
			projectId,
			resourceType: "document",
			name,
			idempotencyKey: resourceKey,
		},
	});
	expect(resource.status()).toBe(201);
	return (await resource.json()).resourceId as string;
}

test("编辑器三模式：Markdown 快捷输入、源码撰写、阅读渲染与快捷键", async ({
	page,
}) => {
	const email = freshEmail("edmode");
	await registerAccount(page, email);
	const resourceId = await createDocument(page, "模式测试文档");
	await page.goto(`/editor?resourceId=${resourceId}`);

	// 默认进入编辑模式（富文本可见）
	await expect(page.getByTestId("editor-rich-body")).toBeVisible({
		timeout: 15_000,
	});

	// 编辑模式：`# ` Markdown 快捷输入 → H1
	await page.locator(".editor-rich-body .ProseMirror").click();
	await page.keyboard.type("# 快速标题");
	await expect(
		page.locator(".editor-rich-body .ProseMirror h1").getByText("快速标题"),
	).toBeVisible({ timeout: 10_000 });

	// 切到源码模式：撰写完整 Markdown，验证源码出现
	await page.getByTestId("editor-rich-toggle").click();
	const source = page.getByTestId("editor-draft-textarea");
	await expect(source).toBeVisible();
	await expect(source).toHaveValue(/# 快速标题/);

	const markdown = [
		"# 主标题",
		"正文 **加粗** 与 [链接](https://example.com)",
		"> 引用段落",
		"```ts",
		"const x = 1;",
		"```",
		"---",
		"- 条目A",
		"1. 条目一",
		"- [x] 完成项",
		"- [ ] 待办项",
	].join("\n");
	await source.fill(markdown);

	// 回到编辑模式：内容仍在同一份 Yjs 文档
	await page.getByTestId("editor-mode-edit").click();
	await expect(page.getByTestId("editor-rich-body")).toBeVisible();
	await expect(page.locator(".editor-rich-body .ProseMirror")).toContainText(
		"主标题",
	);
	await expect(page.locator(".editor-rich-body .ProseMirror")).toContainText(
		"条目A",
	);

	// 阅读模式：全部新块渲染
	await page.getByTestId("editor-mode-reading").click();
	const reading = page.getByTestId("editor-reading-body");
	await expect(reading).toBeVisible();
	await expect(reading.locator("h1")).toHaveText("主标题");
	await expect(reading.getByText("正文", { exact: false })).toBeVisible();
	await expect(reading.locator("strong").getByText("加粗")).toBeVisible();
	await expect(
		reading.locator('a[href="https://example.com"]').getByText("链接"),
	).toBeVisible();
	await expect(reading.locator("blockquote")).toHaveText("引用段落");
	await expect(reading.locator("pre code")).toHaveText("const x = 1;");
	await expect(reading.getByText("条目A")).toBeVisible();
	await expect(reading.getByText("条目一")).toBeVisible();
	const checkboxes = reading.locator('input[type="checkbox"]');
	await expect(checkboxes).toHaveCount(2);
	await expect(checkboxes.nth(0)).toBeChecked();
	await expect(checkboxes.nth(1)).not.toBeChecked();
	await expect(reading.locator("hr")).toHaveCount(1);

	// Ctrl/⌘+E 在阅读 ↔ 编辑间切换
	await page.keyboard.press("Control+e");
	await expect(page.getByTestId("editor-rich-body")).toBeVisible({
		timeout: 10_000,
	});
	await page.keyboard.press("Control+e");
	await expect(page.getByTestId("editor-reading-body")).toBeVisible({
		timeout: 10_000,
	});
});
