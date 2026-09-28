/**
 * ProseMirror runtime grounding (ADR-0050, ADR-0058): the editor-core Schema
 * validates PM docs structurally and round-trips them against the canonical
 * node model. The canonical node model stays authoritative; PM is the rich
 * view layer (extension ADR-0058 added blockquote / code_block / hr /
 * task_list / link mark / heading 1-6).
 */

import { type Node as PMNode, Schema } from "prosemirror-model";

import type { ContentNode, TextNode } from "./index.js";
import { fromProseMirror, toProseMirror } from "./pm.js";

export const schema = new Schema({
	nodes: {
		doc: { content: "block+", toDOM: () => ["div", 0] },
		paragraph: {
			content: "inline*",
			group: "block",
			parseDOM: [{ tag: "p" }],
			toDOM: () => ["p", 0],
		},
		heading: {
			content: "inline*",
			group: "block",
			attrs: { level: { default: 1 } },
			parseDOM: [
				{ tag: "h1", attrs: { level: 1 } },
				{ tag: "h2", attrs: { level: 2 } },
				{ tag: "h3", attrs: { level: 3 } },
				{ tag: "h4", attrs: { level: 4 } },
				{ tag: "h5", attrs: { level: 5 } },
				{ tag: "h6", attrs: { level: 6 } },
			],
			toDOM: (node) => [`h${node.attrs.level}`, 0],
		},
		blockquote: {
			content: "inline*",
			group: "block",
			parseDOM: [{ tag: "blockquote" }],
			toDOM: () => ["blockquote", 0],
		},
		code_block: {
			content: "text*",
			group: "block",
			code: true,
			defining: true,
			attrs: { language: { default: "" } },
			parseDOM: [
				{
					tag: "pre",
					getAttrs: (dom) => ({
						language: (dom as HTMLElement).getAttribute("data-language") ?? "",
					}),
				},
			],
			toDOM: (node) => [
				"pre",
				[
					"code",
					{
						class: node.attrs.language ? `language-${node.attrs.language}` : "",
					},
					0,
				],
			],
		},
		hr: {
			group: "block",
			atom: true,
			selectable: true,
			parseDOM: [{ tag: "hr" }],
			toDOM: () => ["hr"],
		},
		bulletList: {
			content: "listItem+",
			group: "block",
			parseDOM: [{ tag: "ul" }],
			toDOM: () => ["ul", 0],
		},
		orderedList: {
			content: "listItem+",
			group: "block",
			parseDOM: [{ tag: "ol" }],
			toDOM: () => ["ol", 0],
		},
		taskList: {
			content: "taskItem+",
			group: "block",
			parseDOM: [{ tag: "ul[data-task-list]" }],
			toDOM: () => ["ul", { "data-task-list": "true" }, 0],
		},
		listItem: {
			content: "paragraph block*",
			parseDOM: [{ tag: "li" }],
			toDOM: () => ["li", 0],
		},
		taskItem: {
			content: "paragraph block*",
			defining: true,
			attrs: { checked: { default: "false" } },
			parseDOM: [
				{
					tag: "li[data-checked]",
					getAttrs: (dom) => ({
						checked:
							(dom as HTMLElement).getAttribute("data-checked") ?? "false",
					}),
				},
			],
			toDOM: (node) => ["li", { "data-checked": node.attrs.checked }, 0],
		},
		image: {
			group: "block",
			atom: true,
			selectable: true,
			draggable: true,
			attrs: { nodeId: {}, assetId: {}, label: { default: "" } },
			parseDOM: [
				{
					tag: "img[data-asset-kind='image']",
					getAttrs: (dom) => {
						const element = dom as HTMLElement;
						return {
							nodeId: element.dataset.nodeId,
							assetId: element.dataset.assetId,
							label: element.dataset.label ?? element.getAttribute("alt") ?? "",
						};
					},
				},
				{
					tag: "figure[data-asset-kind='image']",
					getAttrs: (dom) => {
						const element = dom as HTMLElement;
						return {
							nodeId: element.dataset.nodeId,
							assetId: element.dataset.assetId,
							label: element.dataset.label ?? "",
						};
					},
				},
			],
			toDOM: (node) => [
				"img",
				{
					"data-asset-kind": "image",
					"data-node-id": node.attrs.nodeId,
					"data-asset-id": node.attrs.assetId,
					"data-label": node.attrs.label,
					alt: node.attrs.label,
				},
			],
		},
		attachment: {
			group: "block",
			atom: true,
			selectable: true,
			draggable: true,
			attrs: { nodeId: {}, assetId: {}, label: { default: "" } },
			parseDOM: [
				{
					tag: "div[data-asset-kind='attachment']",
					getAttrs: (dom) => {
						const element = dom as HTMLElement;
						return {
							nodeId: element.dataset.nodeId,
							assetId: element.dataset.assetId,
							label: element.dataset.label ?? "",
						};
					},
				},
			],
			toDOM: (node) => [
				"div",
				{
					"data-asset-kind": "attachment",
					"data-node-id": node.attrs.nodeId,
					"data-asset-id": node.attrs.assetId,
					"data-label": node.attrs.label,
				},
			],
		},
		text: { group: "inline" },
	},
	marks: {
		strong: {
			parseDOM: [{ tag: "strong" }, { tag: "b" }],
			toDOM: () => ["strong", 0],
		},
		em: {
			parseDOM: [{ tag: "em" }, { tag: "i" }],
			toDOM: () => ["em", 0],
		},
		code: {
			code: true,
			parseDOM: [{ tag: "code" }],
			toDOM: () => ["code", 0],
		},
		link: {
			attrs: { href: { default: null } },
			inclusive: false,
			parseDOM: [
				{
					tag: "a[href]",
					getAttrs: (dom) => ({
						href: (dom as HTMLElement).getAttribute("href"),
					}),
				},
			],
			toDOM: (node) => {
				const { href } = node.attrs;
				return href ? ["a", { href }, 0] : ["a", 0];
			},
		},
	},
});

/** Build a validated ORIGIN node from canonical content nodes. */
export function docFromNodes(nodes: ContentNode[]): PMNode {
	const json = toProseMirror(nodes);
	const viaSchema = schema.nodeFromJSON(json);
	if (viaSchema === null) {
		throw new Error("pm doc does not fit the editor-core schema");
	}
	viaSchema.check();
	return viaSchema;
}

/** Canonical nodes from an ORIGIN PM node (JSON round-trip). */
export function nodesFromDoc(docNode: PMNode): ContentNode[] {
	const json = docNode.toJSON();
	const nodes = fromProseMirror(json as never);
	nodes.forEach((node) => {
		if (node.kind === "text" && typeof (node as TextNode).text !== "string") {
			throw new Error("text node without text");
		}
	});
	return nodes;
}

/** Plain text of the PM doc (including list/newline structure). */
export function textContent(node: PMNode): string {
	return node.textContent;
}
