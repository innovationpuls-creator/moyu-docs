/**
 * ProseMirror-shaped document adapter (arch 02 §editor): maps the canonical
 * content-node tree to ProseMirror node JSON and back. Unknown PM node types
 * are rejected, never silently dropped.
 */

import type { ContentNode, TextMark, TextNode } from "./index.js";
import { ContentNodeError, validateNode } from "./index.js";

export type ProseMirrorJson = {
	type: string;
	attrs?: Record<string, unknown>;
	content?: ProseMirrorJson[];
	text?: string;
	marks?: Array<{ type: string; attrs?: Record<string, unknown> }>;
};

const PM_MARK_NAMES: Record<string, string> = {
	bold: "strong",
	italic: "em",
	code: "code",
	link: "link",
};

const PM_MARKS_TO_CANONICAL: Record<string, TextMark> = {
	strong: "bold",
	em: "italic",
	code: "code",
	link: "link",
};

function textNodeToPm(node: TextNode): ProseMirrorJson {
	const marks = (node.marks ?? []).map((mark) => {
		const type = PM_MARK_NAMES[mark] ?? mark;
		if (type === "link") {
			return { type, attrs: { href: node.href ?? "" } };
		}
		return { type };
	});
	return {
		type: "text",
		text: node.text,
		...(marks.length > 0 ? { marks } : {}),
	};
}

/** Canonical marks + href from a PM text run; unknown marks rejected. */
function marksFromPm(marks: ProseMirrorJson["marks"]): {
	marks: TextMark[];
	href?: string;
} {
	const out: TextMark[] = [];
	let href: string | undefined;
	for (const mark of marks ?? []) {
		const name = PM_MARKS_TO_CANONICAL[mark.type];
		if (name === undefined) {
			throw new ContentNodeError(`unknown pm mark ${mark.type}`);
		}
		if (name === "link") {
			const value = mark.attrs?.href;
			if (typeof value !== "string" || value.length === 0) {
				throw new ContentNodeError("link mark requires a non-empty href");
			}
			href = value;
		}
		out.push(name);
	}
	return { marks: out, ...(href !== undefined ? { href } : {}) };
}

function textFromPm(item: ProseMirrorJson): TextNode {
	if (item.type !== "text") {
		throw new ContentNodeError(`expected a text node, got ${item.type}`);
	}
	const { marks, href } = marksFromPm(item.marks);
	return {
		kind: "text",
		text: item.text ?? "",
		...(marks.length > 0 ? { marks } : {}),
		...(href !== undefined ? { href } : {}),
	};
}

/** Canonical nodes -> ProseMirror node JSON (the editor layer serializes this
 * JSON into a y-prosemirror doc). */
export function toProseMirror(nodes: ContentNode[]): ProseMirrorJson {
	nodes.forEach((node) => {
		validateNode(node);
	});
	return {
		type: "doc",
		content: nodes.map((node) => {
			switch (node.kind) {
				case "text":
					return textNodeToPm(node);
				case "paragraph":
					return {
						type: "paragraph",
						content: (node.children ?? []).map(textNodeToPm),
					};
				case "heading":
					return {
						type: "heading",
						attrs: { level: node.level },
						content: (node.children ?? []).map(textNodeToPm),
					};
				case "blockquote":
					return {
						type: "blockquote",
						content: (node.children ?? []).map(textNodeToPm),
					};
				case "code_block":
					return {
						type: "code_block",
						...(node.language ? { attrs: { language: node.language } } : {}),
						content: node.text ? [{ type: "text", text: node.text }] : [],
					};
				case "hr":
					return { type: "hr" };
				case "list":
					return {
						type: node.ordered ? "orderedList" : "bulletList",
						content: (node.children ?? []).map((child) => ({
							type: "listItem",
							content: [
								{
									type: "paragraph",
									content: (child.children ?? []).map(textNodeToPm),
								},
							],
						})),
					};
				case "task_list":
					return {
						type: "taskList",
						content: (node.children ?? []).map((child) => ({
							type: "taskItem",
							attrs: { checked: child.checked === true ? "true" : "false" },
							content: [
								{
									type: "paragraph",
									content: (child.children ?? []).map(textNodeToPm),
								},
							],
						})),
					};
				case "image":
					return {
						type: "image",
						attrs: {
							nodeId: node.nodeId,
							assetId: node.assetId,
							label: node.label,
						},
					};
				case "attachment":
					return {
						type: "attachment",
						attrs: {
							nodeId: node.nodeId,
							assetId: node.assetId,
							label: node.label,
						},
					};
				default:
					throw new ContentNodeError(
						`$: unsupported kind ${(node as { kind: string }).kind}`,
					);
			}
		}),
	};
}

/** ProseMirror node JSON -> canonical nodes; unknown PM types rejected. */
export function fromProseMirror(doc: ProseMirrorJson | unknown): ContentNode[] {
	if (typeof doc !== "object" || doc === null) {
		throw new ContentNodeError("$: expected a doc node");
	}
	const root = doc as { type?: string; content?: ProseMirrorJson[] };
	if (root.type !== "doc") {
		throw new ContentNodeError(`$: expected type "doc", got ${root.type}`);
	}
	return (root.content ?? []).map(pmNodeToCanonical);
}

function textChildren(
	item: ProseMirrorJson | undefined,
	path: string,
): TextNode[] {
	return (item?.content ?? []).map((child) => {
		if (child.type !== "text") {
			throw new ContentNodeError(
				`${path}: expected a text node, got ${child.type}`,
			);
		}
		return textFromPm(child);
	});
}

function pmNodeToCanonical(item: ProseMirrorJson): ContentNode {
	switch (item.type) {
		case "text":
			return textFromPm(item);
		case "paragraph":
			return {
				kind: "paragraph",
				children: textChildren(item, "paragraph"),
			};
		case "heading": {
			const level = Number(item.attrs?.level ?? 1) as 1 | 2 | 3 | 4 | 5 | 6;
			if (![1, 2, 3, 4, 5, 6].includes(level)) {
				throw new ContentNodeError(`heading level must be 1..6, got ${level}`);
			}
			return {
				kind: "heading",
				level,
				children: textChildren(item, "heading"),
			};
		}
		case "blockquote":
			return {
				kind: "blockquote",
				children: textChildren(item, "blockquote"),
			};
		case "code_block": {
			const language = item.attrs?.language;
			return {
				kind: "code_block",
				text: (item.content ?? [])
					.map((child) => (child.type === "text" ? (child.text ?? "") : ""))
					.join(""),
				...(typeof language === "string" && language.length > 0
					? { language }
					: {}),
			};
		}
		case "hr":
			return { kind: "hr" };
		case "bulletList":
		case "orderedList":
			return {
				kind: "list",
				...(item.type === "orderedList" ? { ordered: true } : {}),
				children: (item.content ?? []).map((listItem) => {
					if (listItem.type !== "listItem") {
						throw new ContentNodeError(
							`list children must be listItems, got ${listItem.type}`,
						);
					}
					const paragraph = (listItem.content ?? [])[0];
					return pmNodeToCanonical(paragraph) as {
						kind: "paragraph";
					};
				}),
			};
		case "taskList":
			return {
				kind: "task_list",
				children: (item.content ?? []).map((listItem) => {
					if (listItem.type !== "taskItem") {
						throw new ContentNodeError(
							`taskList children must be taskItems, got ${listItem.type}`,
						);
					}
					const checkedValue = listItem.attrs?.checked;
					const checked = checkedValue === true || checkedValue === "true";
					const paragraph = (listItem.content ?? [])[0];
					return {
						kind: "paragraph",
						...(checked ? { checked } : {}),
						children:
							paragraph?.type === "paragraph"
								? textChildren(paragraph, "taskItem")
								: [],
					} as ContentNode;
				}) as Array<{
					kind: "paragraph";
					checked?: boolean;
					children?: TextNode[];
				}>,
			};
		case "image":
		case "attachment": {
			const attrs = item.attrs ?? {};
			const node: ContentNode = {
				kind: item.type as "image" | "attachment",
				nodeId: String(attrs.nodeId ?? ""),
				assetId: String(attrs.assetId ?? ""),
				label: String(attrs.label ?? ""),
			};
			validateNode(node);
			return node;
		}
		default:
			throw new ContentNodeError(`unknown pm type ${item.type}`);
	}
}
