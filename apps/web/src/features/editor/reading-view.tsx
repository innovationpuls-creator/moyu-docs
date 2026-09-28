import type { ContentNode, TextNode } from "@dom/editor-core";
import { Fragment, type ReactNode } from "react";
import { client } from "../../shared/api/client";

function markSpan(node: TextNode, children: ReactNode): ReactNode {
	let output = children;
	for (const mark of node.marks ?? []) {
		if (mark === "bold") output = <strong>{output}</strong>;
		else if (mark === "italic") output = <em>{output}</em>;
		else if (mark === "code") output = <code>{output}</code>;
		else if (mark === "link") {
			const href = node.href ?? "";
			const safe = /^(https?:|mailto:)/i.test(href) ? href : "";
			output = safe ? (
				<a href={safe} target="_blank" rel="noreferrer noopener">
					{output}
				</a>
			) : (
				<span>{output}</span>
			);
		}
	}
	return output;
}

function Inline({ nodes }: { nodes?: TextNode[] }) {
	return (
		<>
			{(nodes ?? []).map((child, index) => (
				// biome-ignore lint/suspicious/noArrayIndexKey: 文本书按序渲染，无稳定身份
				<Fragment key={index}>{markSpan(child, child.text)}</Fragment>
			))}
		</>
	);
}

function Block({ node }: { node: ContentNode }) {
	switch (node.kind) {
		case "text":
			return <span>{node.text}</span>;
		case "paragraph":
			return (
				<p>
					<Inline nodes={node.children} />
				</p>
			);
		case "heading": {
			const Tag = `h${node.level}` as "h1" | "h2" | "h3" | "h4" | "h5" | "h6";
			return (
				<Tag>
					<Inline nodes={node.children} />
				</Tag>
			);
		}
		case "blockquote":
			return (
				<blockquote>
					<Inline nodes={node.children} />
				</blockquote>
			);
		case "code_block":
			return (
				<pre className="reading-code-block">
					{node.language && (
						<span className="reading-code-lang">{node.language}</span>
					)}
					<code>{node.text}</code>
				</pre>
			);
		case "hr":
			return <hr />;
		case "list":
			if (node.ordered) {
				return (
					<ol>
						{(node.children ?? []).map((item, index) => (
							// biome-ignore lint/suspicious/noArrayIndexKey: 列表项按序渲染
							<li key={index}>
								<Inline nodes={item.children} />
							</li>
						))}
					</ol>
				);
			}
			return (
				<ul>
					{(node.children ?? []).map((item, index) => (
						// biome-ignore lint/suspicious/noArrayIndexKey: 列表项按序渲染
						<li key={index}>
							<Inline nodes={item.children} />
						</li>
					))}
				</ul>
			);
		case "task_list":
			return (
				<ul className="reading-task-list">
					{(node.children ?? []).map((item, index) => (
						// biome-ignore lint/suspicious/noArrayIndexKey: 列表项按序渲染
						<li key={index}>
							<input
								type="checkbox"
								checked={item.checked === true}
								disabled
								aria-label="任务完成状态"
							/>
							<Inline nodes={item.children} />
						</li>
					))}
				</ul>
			);
		case "image":
			return (
				<img src={client.assetUrl(node.assetId)} alt={node.label || "图片"} />
			);
		case "attachment":
			return (
				<p className="reading-attachment">
					<a
						href={client.assetUrl(node.assetId)}
						target="_blank"
						rel="noreferrer noopener"
					>
						📎 {node.label || "附件"}
					</a>
				</p>
			);
	}
}

export function ReadingView({ nodes }: { nodes: ContentNode[] }) {
	const hasContent = nodes.some((node) => node.kind !== "text");
	return (
		<div className="reading-view" data-testid="editor-reading-body">
			{hasContent ? (
				nodes.map((node, index) => (
					// biome-ignore lint/suspicious/noArrayIndexKey: 块按序渲染
					<Block key={index} node={node} />
				))
			) : (
				<p className="reading-empty">（空文档）</p>
			)}
		</div>
	);
}
