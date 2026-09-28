import { describe, expect, it } from "vitest";

import { ContentNodeError } from "../src/index.js";
import { fromProseMirror, toProseMirror } from "../src/pm.js";

describe("ProseMirror adapter", () => {
	it("maps canonical nodes to a pm doc and back", () => {
		const nodes = [
			{
				kind: "heading",
				level: 2,
				children: [{ kind: "text", text: "小标题" }],
			},
			{
				kind: "paragraph",
				children: [
					{ kind: "text", text: "正文" },
					{ kind: "text", text: "加粗", marks: ["bold"] },
				],
			},
		] as never[];
		const pm = toProseMirror(nodes);
		expect(pm.type).toBe("doc");
		expect(pm.content?.[0]).toMatchObject({
			type: "heading",
			attrs: { level: 2 },
		});
		const round = fromProseMirror(pm);
		expect(round).toHaveLength(2);
		expect(round[1].kind).toBe("paragraph");
	});

	it("marks map to PM mark names", () => {
		const pm = toProseMirror([
			{
				kind: "text",
				text: "x",
				marks: ["bold", "italic"],
			},
		] as never[]);
		expect(pm.content?.[0]).toMatchObject({
			marks: [{ type: "strong" }, { type: "em" }],
		});
	});

	it("rejects unknown PM node types on the way in", () => {
		expect(() =>
			fromProseMirror({
				type: "doc",
				content: [{ type: "diagram", src: "x" }],
			}),
		).toThrowError(ContentNodeError);
	});

	it("maps bulletList to list nodes", () => {
		const pm = toProseMirror([
			{
				kind: "list",
				children: [
					{
						kind: "paragraph",
						children: [{ kind: "text", text: "条目" }],
					},
				],
			},
		] as never[]);
		expect(pm.content?.[0].type).toBe("bulletList");
		const back = fromProseMirror(pm);
		expect(back[0].kind).toBe("list");
	});

	it("round-trips modern blocks through PM JSON", () => {
		const nodes = [
			{
				kind: "heading" as const,
				level: 5 as const,
				children: [{ kind: "text" as const, text: "五级标题" }],
			},
			{
				kind: "blockquote" as const,
				children: [{ kind: "text" as const, text: "引用内容" }],
			},
			{
				kind: "code_block" as const,
				text: "const a = 1",
				language: "ts",
			},
			{ kind: "hr" as const },
			{
				kind: "task_list" as const,
				children: [
					{
						kind: "paragraph" as const,
						checked: true,
						children: [{ kind: "text" as const, text: "完成项" }],
					},
					{
						kind: "paragraph" as const,
						checked: false,
						children: [{ kind: "text" as const, text: "待办项" }],
					},
				],
			},
		] as never[];
		const round = fromProseMirror(toProseMirror(nodes)) as unknown as Array<
			Record<string, unknown>
		>;
		expect(round[0]).toMatchObject({ kind: "heading", level: 5 });
		expect(round[1]).toMatchObject({ kind: "blockquote" });
		expect(round[2]).toMatchObject({
			kind: "code_block",
			text: "const a = 1",
			language: "ts",
		});
		expect(round[3]).toMatchObject({ kind: "hr" });
		const taskList = round[4] as {
			kind: "task_list";
			children: Array<{ kind: string; checked?: boolean }>;
		};
		expect(taskList.kind).toBe("task_list");
		expect(taskList.children[0]).toMatchObject({
			kind: "paragraph",
			checked: true,
		});
		expect(taskList.children[1].checked).toBeUndefined();
	});

	it("carries marks (including link href) through PM JSON", () => {
		const nodes = [
			{
				kind: "paragraph",
				children: [
					{ kind: "text", text: "加粗", marks: ["bold"] },
					{
						kind: "text",
						text: "链接",
						marks: ["link"],
						href: "https://example.com",
					},
					{ kind: "text", text: "普通" },
				],
			},
		] as never[];
		const round = fromProseMirror(toProseMirror(nodes));
		const text = (
			round[0] as {
				children: Array<{ kind: string; marks?: string[]; href?: string }>;
			}
		).children;
		expect(text[0].marks).toContain("bold");
		expect(text[1]).toMatchObject({
			marks: ["link"],
			href: "https://example.com",
		});
		expect(text[2].marks).toBeUndefined();
	});
});
