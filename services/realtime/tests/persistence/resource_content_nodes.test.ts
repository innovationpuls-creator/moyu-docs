import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import {
	docFromNodes,
	normalizeSnapshot,
	snapshotFromDoc,
} from "../../src/persistence/resource_content.js";

const RICH_SNAPSHOT = {
	text: "",
	nodes: [
		{
			kind: "heading" as const,
			level: 4 as const,
			children: [{ kind: "text" as const, text: "小节" }],
		},
		{
			kind: "blockquote" as const,
			children: [{ kind: "text" as const, text: "引用" }],
		},
		{ kind: "code_block" as const, text: "const x = 1;", language: "ts" },
		{ kind: "hr" as const },
		{
			kind: "task_list" as const,
			children: [
				{
					kind: "paragraph" as const,
					checked: true,
					children: [{ kind: "text" as const, text: "完成" }],
				},
				{
					kind: "paragraph" as const,
					children: [{ kind: "text" as const, text: "待办" }],
				},
			],
		},
		{
			kind: "paragraph" as const,
			children: [
				{ kind: "text" as const, text: "链接 " },
				{
					kind: "text" as const,
					text: "文档",
					marks: ["link"] as const,
					href: "https://example.com",
				},
			],
		},
	],
};

describe("resource content node mirror", () => {
	it("round-trips modern block kinds through docFromNodes / snapshotFromDoc", () => {
		const doc = docFromNodes(RICH_SNAPSHOT.nodes);
		const snapshot = snapshotFromDoc(doc);
		expect(snapshot.nodes).toEqual(RICH_SNAPSHOT.nodes);
		expect(snapshot.text).toBe(
			"小节\n引用\nconst x = 1;\n---\n完成\n待办\n链接 文档",
		);
		doc.destroy();
	});

	it("accepts modern kinds through normalizeSnapshot", () => {
		const normalized = normalizeSnapshot(RICH_SNAPSHOT);
		expect(normalized.nodes[0]).toMatchObject({ kind: "heading", level: 4 });
		expect(normalized.nodes[4]).toMatchObject({ kind: "task_list" });
		expect(normalized.nodes[5]).toMatchObject({ kind: "paragraph" });
	});

	it("rejects invalid modern shapes like legacy edits", () => {
		expect(() =>
			normalizeSnapshot({
				text: "",
				nodes: [{ kind: "heading", level: 7, children: [] }],
			}),
		).toThrowError("invalid Resource content");
		expect(() =>
			normalizeSnapshot({
				text: "",
				nodes: [{ kind: "text", text: "x", marks: ["link"] }],
			}),
		).toThrowError("link mark href");
		expect(() =>
			normalizeSnapshot({
				text: "",
				nodes: [{ kind: "code_block", text: 7 }],
			}),
		).toThrowError("invalid Resource content");
	});

	it("keeps the Yjs fragment readable through the canonical XML layout", () => {
		const doc = docFromNodes(RICH_SNAPSHOT.nodes);
		const fragment = doc.getXmlFragment("prosemirror");
		const names = fragment.toArray().map((item) => {
			if (!(item instanceof Y.XmlElement))
				return String(item?.constructor?.name);
			return item.nodeName;
		});
		expect(names).toEqual([
			"heading",
			"blockquote",
			"code_block",
			"hr",
			"taskList",
			"paragraph",
		]);
		const taskList = fragment.get(4) as Y.XmlElement;
		expect(taskList.getAttribute("checked")).toBeUndefined();
		const taskItem = taskList.get(0) as Y.XmlElement;
		expect(taskItem.nodeName).toBe("taskItem");
		expect(taskItem.getAttribute("checked")).toBe("true");
		const secondItem = taskList.get(1) as Y.XmlElement;
		expect(secondItem.getAttribute("checked")).toBe("false");
		const codeBlock = fragment.get(2) as Y.XmlElement;
		expect(codeBlock.getAttribute("language")).toBe("ts");
		doc.destroy();
	});
});
