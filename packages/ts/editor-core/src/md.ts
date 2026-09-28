/**
 * Markdown projection (arch 02 §export, ADR-0058): canonical content nodes <->
 * the document's Markdown subset (headings 1-6, bullet/ordered/task lists,
 * blockquotes, code fences, horizontal rules, bold/italic/code/link marks,
 * asset tokens). Round-tripping is loss-tolerant for unsupported constructs
 * (they degrade to plain text) but never throws on input.
 */

import {
	assetReferenceToken,
	parseAssetReferenceToken,
} from "./asset_reference.js";
import type { ContentNode, TextNode } from "./index.js";
import { ContentNodeError } from "./index.js";

function escapeMd(text: string): string {
	return text
		.replace(/\*/g, "\\*")
		.replace(/`/g, "\\`")
		.replace(/\[/g, "\\[")
		.replace(/\]/g, "\\]");
}

function unescapeMd(text: string): string {
	return text.replace(/\\([*`[\]])/g, "$1");
}

function textToMd(node: TextNode): string {
	let out = escapeMd(node.text);
	for (const mark of node.marks ?? []) {
		if (mark === "bold") out = `**${out}**`;
		else if (mark === "italic") out = `*${out}*`;
		else if (mark === "code") out = `\`${out}\``;
		else if (mark === "link") out = `[${out}](${node.href ?? ""})`;
	}
	return out;
}

function inlineToMd(children?: TextNode[]): string {
	return (children ?? []).map((child) => textToMd(child)).join("");
}

/** Canonical nodes -> markdown (block level). */
export function nodesToMarkdown(nodes: ContentNode[]): string {
	const parts: string[] = [];
	for (const node of nodes) {
		switch (node.kind) {
			case "text":
				parts.push(textToMd(node));
				break;
			case "paragraph":
				parts.push(inlineToMd(node.children));
				break;
			case "heading":
				parts.push("#".repeat(node.level) + " " + inlineToMd(node.children));
				break;
			case "blockquote":
				parts.push("> " + inlineToMd(node.children));
				break;
			case "code_block":
				parts.push("```" + (node.language ?? "") + "\n" + node.text + "\n```");
				break;
			case "hr":
				parts.push("---");
				break;
			case "list":
				(node.children ?? []).forEach((item, index) => {
					const bullet = node.ordered ? `${index + 1}. ` : "- ";
					parts.push(bullet + inlineToMd(item.children));
				});
				break;
			case "task_list":
				for (const item of node.children ?? []) {
					const marker = item.checked === true ? "- [x] " : "- [ ] ";
					parts.push(marker + inlineToMd(item.children));
				}
				break;
			case "image":
				parts.push(assetReferenceToken(node.kind, node.assetId, node.label));
				break;
			case "attachment":
				parts.push(assetReferenceToken(node.kind, node.assetId, node.label));
				break;
		}
	}
	return parts.join("\n");
}

const INLINE_TOKEN =
	/(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`|\[[^\]\n]+]\([^)\n]+\))/g;

/** Bounded inline parse: **bold**, *italic*, `code`, [label](url). */
function inlineFromMd(text: string): TextNode[] {
	const nodes: TextNode[] = [];
	let last = 0;
	for (const match of text.matchAll(INLINE_TOKEN)) {
		const index = match.index ?? 0;
		if (index > last) {
			nodes.push({ kind: "text", text: unescapeMd(text.slice(last, index)) });
		}
		const token = match[0];
		if (token.startsWith("**") && token.endsWith("**")) {
			nodes.push({ kind: "text", text: token.slice(2, -2), marks: ["bold"] });
		} else if (token.startsWith("*") && token.endsWith("*")) {
			nodes.push({ kind: "text", text: token.slice(1, -1), marks: ["italic"] });
		} else if (token.startsWith("`")) {
			nodes.push({ kind: "text", text: token.slice(1, -1), marks: ["code"] });
		} else {
			const link = /^\[([^\]]+)]\(([^)]+)\)$/.exec(token);
			if (link) {
				nodes.push({
					kind: "text",
					text: link[1],
					marks: ["link"],
					href: link[2],
				});
			} else {
				nodes.push({ kind: "text", text: token });
			}
		}
		last = index + token.length;
	}
	if (last < text.length) {
		nodes.push({ kind: "text", text: unescapeMd(text.slice(last)) });
	}
	return nodes.length > 0 ? nodes : [{ kind: "text", text: "" }];
}

/** Bounded markdown -> canonical nodes (unsupported syntax becomes text). */
export function markdownToNodes(markdown: string): ContentNode[] {
	const nodes: ContentNode[] = [];
	const lines = markdown.split("\n");
	let codeFence: { language: string; lines: string[] } | null = null;
	for (const rawLine of lines) {
		const trimmed = rawLine.trim();
		if (codeFence !== null) {
			if (/^```\s*$/.test(trimmed)) {
				if (codeFence.lines.length > 0) {
					nodes.push({
						kind: "code_block",
						text: codeFence.lines.join("\n"),
						...(codeFence.language ? { language: codeFence.language } : {}),
					});
				}
				codeFence = null;
				continue;
			}
			codeFence.lines.push(rawLine);
			continue;
		}
		if (trimmed === "") continue;
		const fence = /^```(\S*)\s*$/.exec(trimmed);
		if (fence) {
			codeFence = { language: fence[1] ?? "", lines: [] };
			continue;
		}
		const heading = /^(#{1,6})\s+(.*)$/.exec(rawLine);
		if (heading) {
			nodes.push({
				kind: "heading",
				level: heading[1].length as 1 | 2 | 3 | 4 | 5 | 6,
				children: inlineFromMd(heading[2]),
			});
			continue;
		}
		const task = /^\s*[-*]\s+\[( |x|X)\]\s+(.*)$/.exec(rawLine);
		if (task) {
			nodes.push({
				kind: "task_list",
				children: [
					{
						kind: "paragraph",
						...(task[1].toLowerCase() === "x" ? { checked: true } : {}),
						children: inlineFromMd(task[2]),
					},
				],
			});
			continue;
		}
		const asset = parseAssetReferenceToken(rawLine);
		if (asset) {
			nodes.push({
				kind: asset.kind,
				nodeId: `n_${crypto.randomUUID()}`,
				assetId: asset.assetId,
				label: asset.label,
			});
			continue;
		}
		const bullet = /^\s*[-*]\s+(.*)$/.exec(rawLine);
		if (bullet) {
			nodes.push({
				kind: "list",
				children: [{ kind: "paragraph", children: inlineFromMd(bullet[1]) }],
			});
			continue;
		}
		const ordered = /^\s*(\d+)[.)]\s+(.*)$/.exec(rawLine);
		if (ordered) {
			nodes.push({
				kind: "list",
				ordered: true,
				children: [{ kind: "paragraph", children: inlineFromMd(ordered[2]) }],
			});
			continue;
		}
		const quote = /^\s*>\s?(.*)$/.exec(rawLine);
		if (quote) {
			nodes.push({ kind: "blockquote", children: inlineFromMd(quote[1]) });
			continue;
		}
		const hr = /^(-{3,}|\*{3,}|_{3,})\s*$/.exec(trimmed);
		if (hr) {
			nodes.push({ kind: "hr" });
			continue;
		}
		nodes.push({ kind: "paragraph", children: inlineFromMd(rawLine) });
	}
	if (codeFence !== null && codeFence.lines.length > 0) {
		nodes.push({
			kind: "code_block",
			text: codeFence.lines.join("\n"),
			...(codeFence.language ? { language: codeFence.language } : {}),
		});
	}
	return nodes;
}

export function _mdErrorCheck(text: string): void {
	if (typeof text !== "string") {
		throw new ContentNodeError("markdown must be a string");
	}
}
