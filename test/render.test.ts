// Renders an AssistantMessageComponent with hidden thinking, with and without the extension.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { AssistantMessage } from "@earendil-works/pi-ai";
import { AssistantMessageComponent, initTheme, type Theme } from "@earendil-works/pi-coding-agent";
import { type Container, MouseRegion, type TuiMouseEvent, visibleWidth } from "@earendil-works/pi-tui";
import thinkingPreview from "../src/index.ts";

const strip = (s: string) => s.replace(/\x1b\[[0-9;]*m|\x1b\][^\x07]*\x07/g, "");

const getGlobalTheme = (): Theme => {
	const theme = (globalThis as Record<symbol, Theme | undefined>)[Symbol.for("@earendil-works/pi-coding-agent:theme")];
	assert.ok(theme, "expected initialized global theme");
	return theme;
};

async function withExtension(mode: "tui" | "rpc", run: () => Promise<void> | void): Promise<void> {
	initTheme("dark");
	const handlers = new Map<string, (e: unknown, ctx: unknown) => Promise<void>>();
	thinkingPreview({ on: (name: string, h: never) => handlers.set(name, h) } as never);
	await handlers.get("session_start")!({}, { mode, hasUI: true, ui: { theme: getGlobalTheme() } });
	try {
		await run();
	} finally {
		await handlers.get("session_shutdown")!({}, {});
	}
}

const message = {
	role: "assistant",
	content: [
		{ type: "thinking", thinking: "First I read the file.\nThen I check the tests.\nFinally I write the fix." },
		{ type: "text", text: "Done." },
	],
	stopReason: "stop",
} as unknown as AssistantMessage;

test("hidden thinking shows last two lines, the first faded and themed", async () => {
	await withExtension("tui", () => {
		const c = new AssistantMessageComponent(message, true);
		const raw = c.render(80);
		const lines = raw.map(strip);
		assert.ok(lines.some((l) => l.includes("Then I check the tests.")));
		assert.ok(lines.some((l) => l.includes("Finally I write the fix.")));
		assert.ok(!lines.some((l) => l.includes("First I read")));
		assert.ok(!lines.some((l) => l.includes("Thinking...")));

		const fadedLine = raw.find((l) => strip(l).includes("Then I check"))!;
		assert.ok(fadedLine.includes("\x1b[2m"), "line before last is dim");
		assert.ok(fadedLine.includes("\x1b[38;"), "line uses thinkingText theme color");

		c.setHideThinkingBlock(false);
		assert.ok(c.render(80).map(strip).some((l) => l.includes("First I read")), "expanded shows full text");
	});

	const plain = new AssistantMessageComponent(message, true).render(80).map(strip);
	assert.ok(plain.some((l) => l.includes("Thinking...")), "uninstall restores label");
});

test("ignores non-tui modes such as rpc", async () => {
	await withExtension("rpc", () => {
		const lines = new AssistantMessageComponent(message, true).render(80).map(strip);
		assert.ok(lines.some((l) => l.includes("Thinking...")));
		assert.ok(!lines.some((l) => l.includes("Then I check the tests.")));
	});
});

test("clamps padding at narrow widths and expands tabs", async () => {
	const thinkingOnly = {
		role: "assistant",
		content: [{ type: "thinking", thinking: "Line one\nLine two\nLine three" }],
		stopReason: "stop",
	} as unknown as AssistantMessage;

	await withExtension("tui", () => {
		const padded = new AssistantMessageComponent(thinkingOnly, true, undefined, "Thinking...", 2);
		for (const width of [1, 2, 3, 4]) {
			for (const line of padded.render(width)) {
				assert.ok(visibleWidth(line) <= width, `width=${width}: visibleWidth ${visibleWidth(line)} > ${width}`);
			}
		}

		const tabbed = {
			role: "assistant",
			content: [{ type: "thinking", thinking: "\tfoo\tbar\n\tbaz" }],
			stopReason: "stop",
		} as unknown as AssistantMessage;
		const lines = new AssistantMessageComponent(tabbed, true).render(80).map(strip);
		assert.ok(lines.every((l) => !l.includes("\t")), "raw tabs are normalized");
		assert.ok(lines.some((l) => l.includes("foo   bar")));
		assert.ok(lines.some((l) => l.includes("   baz")));
	});
});

test("click expands one thinking run independently and empty label stays hidden", async () => {
	const multi = {
		role: "assistant",
		content: [
			{ type: "thinking", thinking: "A1\nA2\nA3" },
			{ type: "text", text: "Middle text" },
			{ type: "thinking", thinking: "B1\nB2\nB3" },
		],
		stopReason: "stop",
	} as unknown as AssistantMessage;

	await withExtension("tui", () => {
		const c = new AssistantMessageComponent(multi, true);
		const regions = (c as unknown as { contentContainer: Container }).contentContainer.children.filter(
			(child): child is MouseRegion => child instanceof MouseRegion,
		);
		assert.equal(regions.length, 2);

		const click: TuiMouseEvent = {
			type: "click",
			button: "left",
			x: 0,
			y: 0,
			screenX: 0,
			screenY: 0,
			width: 80,
			height: 2,
			shift: false,
			alt: false,
			ctrl: false,
		};
		regions[0].handleMouse(click);

		const lines = c.render(80).map(strip);
		assert.ok(lines.some((l) => l.includes("A1")), "clicked run expands");
		assert.ok(lines.some((l) => l.includes("B2")) && lines.some((l) => l.includes("B3")), "other run stays tailed");
		assert.ok(!lines.some((l) => l.includes("B1")), "other run keeps only last two lines");

		const emptyLabel = new AssistantMessageComponent(message, true, undefined, "").render(80).map(strip);
		assert.ok(!emptyLabel.some((l) => l.includes("Finally I write")));
		assert.ok(!emptyLabel.some((l) => l.includes("Thinking...")));
	});
});
