import { describe, expect, it } from "vitest";
import { toText } from "../src/index.js";
import { markdownToNodes, nodesToMarkdown } from "../src/md.js";

describe("markdown projection", () => {
	it("exports blocks with headings, paragraphs, lists and marks", () => {
		const nodes = [
			{ kind: "heading", level: 1, children: [{ kind: "text", text: "标题" }] },
			{
				kind: "paragraph",
				children: [{ kind: "text", text: "重点", marks: ["bold"] }],
			},
			{
				kind: "list",
				children: [
					{ kind: "paragraph", children: [{ kind: "text", text: "A" }] },
				],
			},
		] as never[];
		expect(nodesToMarkdown(nodes)).toBe("# 标题\n**重点**\n- A");
	});

	it("parses a bounded markdown document back into nodes", () => {
		const nodes = markdownToNodes("# 标题\n**重点**\n- 条目");
		expect(nodes).toHaveLength(3);
		expect(nodes[0].kind).toBe("heading");
		expect(nodes[1].kind).toBe("paragraph");
		const firstText = (nodes[1] as { children?: Array<{ marks?: string[] }> })
			.children?.[0];
		expect(firstText?.marks).toContain("bold");
		expect(toText(nodes)).toBe("标题\n重点\n条目");
	});

	it("degrades unsupported syntax to plain text (never throws)", () => {
		expect(() => markdownToNodes("[link](x)")).not.toThrowError();
		const nodes = markdownToNodes("[link](x)");
		expect(nodes[0].kind).toBe("paragraph");
	});

	it("round-trips a simple document", () => {
		const md = "# 主题\n正文段落\n";
		expect(nodesToMarkdown(markdownToNodes(md))).toBe("# 主题\n正文段落");
	});

	it("parses and re-exports the full bounded subset", () => {
		const md = [
			"# 标题",
			"###### 六级",
			"正文 **加粗** *斜体* `代码` [链接](https://example.com)",
			"> 引用",
			"```ts",
			"const x = 1;",
			"```",
			"---",
			"- 无序",
			"1. 有序",
			"- [x] 完成",
			"- [ ] 待办",
			"![图 1.png](asset://asset-image-1)",
			"[notes.txt](asset://asset-file-1)",
		].join("\n");
		expect(() => markdownToNodes(md)).not.toThrowError();
		const nodes = markdownToNodes(md);
		expect(nodes[0]).toMatchObject({ kind: "heading", level: 1 });
		expect(nodes[1]).toMatchObject({ kind: "heading", level: 6 });
		const paragraph = nodes[2] as {
			children: Array<{ marks?: string[]; href?: string }>;
		};
		// "正文 " + **加粗** + " " + *斜体* + " " + `代码` + " " + [链接](url)
		expect(paragraph.children).toHaveLength(8);
		expect(paragraph.children[1].marks).toContain("bold");
		expect(paragraph.children[3].marks).toContain("italic");
		expect(paragraph.children[5].marks).toContain("code");
		expect(paragraph.children[7]).toMatchObject({
			marks: ["link"],
			href: "https://example.com",
		});
		expect(nodes[3]).toMatchObject({ kind: "blockquote" });
		expect(nodes[4]).toMatchObject({ kind: "code_block", language: "ts" });
		expect(nodes[5]).toMatchObject({ kind: "hr" });
		expect(nodes[6]).toMatchObject({ kind: "list" });
		expect(nodes[7]).toMatchObject({ kind: "list", ordered: true });
		expect(nodes[8]).toMatchObject({ kind: "task_list" });
		const task = nodes[8] as {
			kind: "task_list";
			children: Array<{ checked?: boolean }>;
		};
		expect(task.children[0].checked).toBe(true);
		const pending = nodes[9] as {
			kind: "task_list";
			children: Array<{ checked?: boolean }>;
		};
		expect(pending.children[0].checked).toBeUndefined();
		expect(nodes[10]).toMatchObject({
			kind: "image",
			assetId: "asset-image-1",
		});
		expect(nodes[11]).toMatchObject({
			kind: "attachment",
			assetId: "asset-file-1",
		});

		const reexported = nodesToMarkdown(nodes);
		expect(reexported).toContain("# 标题");
		expect(reexported).toContain("###### 六级");
		expect(reexported).toContain("**加粗**");
		expect(reexported).toContain("[链接](https://example.com)");
		expect(reexported).toContain("> 引用");
		expect(reexported).toContain("```ts\nconst x = 1;\n```");
		expect(reexported).toContain("---");
		expect(reexported).toContain("- 无序");
		expect(reexported).toContain("1. 有序");
		expect(reexported).toContain("- [x] 完成");
		expect(reexported).toContain("- [ ] 待办");
		// asset tokens keep the canonical URI-encoded label form
		expect(reexported).toContain("![%E5%9B%BE 1.png](asset://asset-image-1)");
		expect(reexported).toContain("[notes.txt](asset://asset-file-1)");
		// and the re-exported markdown parses back to the same asset nodes
		const reparsed = markdownToNodes(reexported);
		expect(reparsed[10]).toMatchObject({
			kind: "image",
			assetId: "asset-image-1",
			label: "图 1.png",
		});
		expect(reparsed[11]).toMatchObject({
			kind: "attachment",
			assetId: "asset-file-1",
			label: "notes.txt",
		});
	});

	it("round-trips modern blocks (line-based, loss-tolerant)", () => {
		const nodes = [
			{ kind: "heading", level: 3, children: [{ kind: "text", text: "小节" }] },
			{
				kind: "task_list",
				children: [
					{
						kind: "paragraph",
						checked: true,
						children: [{ kind: "text", text: "A" }],
					},
					{
						kind: "paragraph",
						checked: false,
						children: [{ kind: "text", text: "B" }],
					},
				],
			},
			{ kind: "code_block", text: "a\nb", language: "js" },
		] as never[];
		const md = nodesToMarkdown(nodes);
		const back = markdownToNodes(md);
		expect(back[0]).toMatchObject({ kind: "heading", level: 3 });
		// each task line parses to its own task_list node
		const first = back[1] as {
			kind: "task_list";
			children: Array<{ checked?: boolean }>;
		};
		expect(first.kind).toBe("task_list");
		expect(first.children[0].checked).toBe(true);
		const second = back[2] as {
			kind: "task_list";
			children: Array<{ checked?: boolean }>;
		};
		expect(second.children[0].checked).toBeUndefined();
		expect(back[3]).toMatchObject({
			kind: "code_block",
			text: "a\nb",
			language: "js",
		});
	});
});
