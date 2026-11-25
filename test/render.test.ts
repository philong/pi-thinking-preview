// Renders an AssistantMessageComponent with hidden thinking, with and without the extension.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { AssistantMessage } from "@earendil-works/pi-ai";
import { AssistantMessageComponent, initTheme } from "@earendil-works/pi-coding-agent";
import thinkingPreview from "../src/index.ts";

const strip = (s: string) => s.replace(/\x1b\[[0-9;]*m|\x1b\][^\x07]*\x07/g, "");

const message = {
	role: "assistant",
	content: [
		{ type: "thinking", thinking: "First I read the file.\nThen I check the tests.\nFinally I write the fix." },
		{ type: "text", text: "Done." },
	],
	stopReason: "stop",
} as unknown as AssistantMessage;

test("hidden thinking shows last two lines, the first faded", async () => {
	initTheme("dark");
	const handlers = new Map<string, (e: unknown, ctx: unknown) => Promise<void>>();
	thinkingPreview({ on: (name: string, h: never) => handlers.set(name, h) } as never);
	await handlers.get("session_start")!({}, { hasUI: true, ui: {} });

	const c = new AssistantMessageComponent(message, true);
	const raw = c.render(80);
	const lines = raw.map(strip);
	assert.ok(lines.some((l) => l.includes("Then I check the tests.")));
	assert.ok(lines.some((l) => l.includes("Finally I write the fix.")));
	assert.ok(!lines.some((l) => l.includes("First I read")));
	assert.ok(!lines.some((l) => l.includes("Thinking...")));
	const fadedLine = raw.find((l) => strip(l).includes("Then I check"))!;
	assert.ok(fadedLine.includes("\x1b[2m"), "line before last is dim");

	c.setHideThinkingBlock(false);
	assert.ok(c.render(80).map(strip).some((l) => l.includes("First I read")), "expanded shows full text");

	await handlers.get("session_shutdown")!({}, {});
	const plain = new AssistantMessageComponent(message, true).render(80).map(strip);
	assert.ok(plain.some((l) => l.includes("Thinking...")), "uninstall restores label");
});
