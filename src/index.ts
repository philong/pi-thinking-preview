/**
 * pi-thinking-preview
 *
 * When thinking blocks are hidden (Ctrl+T, or `hideThinkingBlock: true`), pi normally
 * replaces each thinking run with a one-line label ("Thinking..."). This extension
 * replaces that label with the last two lines of the thinking text instead:
 *
 *   ...the line before last, rendered faded
 *   the last line, rendered as normal thinking text
 *
 * While the model streams, the two lines scroll like a ticker. Clicking the preview
 * still expands the block, exactly like clicking the label.
 *
 * How it works: pi has no per-block hook for hidden thinking, so the extension wraps
 * `AssistantMessageComponent.prototype.updateContent`. After the original builds the
 * children, every hidden thinking run's `MouseRegion` gets its label `Text` swapped
 * for a `ThinkingTail` component. The patch is removed on `session_shutdown` and is
 * idempotent across `/reload`.
 */

import {
	AssistantMessageComponent,
	type ExtensionAPI,
	type Theme,
} from "@earendil-works/pi-coding-agent";
import type { AssistantMessage } from "@earendil-works/pi-ai";
import {
	type Component,
	type Container,
	MouseRegion,
	truncateToWidth,
	wrapTextWithAnsi,
} from "@earendil-works/pi-tui";

/** Number of trailing lines shown for a hidden thinking run. */
const TAIL_LINES = 2;

const DIM_ON = "\x1b[2m";
const DIM_OFF = "\x1b[22m";

/** Shared across reloads so a second load never wraps an already wrapped method. */
const ORIGINAL_KEY = Symbol.for("pi-thinking-preview.originalUpdateContent");

/** Private fields of AssistantMessageComponent this extension reads (runtime-visible, TS-private). */
interface AssistantMessageInternals {
	contentContainer: Container;
	hideThinkingBlock: boolean;
	hiddenThinkingLabel: string;
	outputPad: number;
	thinkingVisibilityOverrides: Map<number, boolean>;
}

type UpdateContent = (this: AssistantMessageComponent, message: AssistantMessage, isStreaming?: boolean) => void;

interface PatchableProto {
	updateContent: UpdateContent;
	[ORIGINAL_KEY]?: UpdateContent;
}

let currentTheme: Theme | undefined;

export default function thinkingPreview(pi: ExtensionAPI) {
	pi.on("session_start", async (_event, ctx) => {
		if (ctx.mode !== "tui") return;
		currentTheme = ctx.ui.theme;
		install();
	});

	pi.on("session_shutdown", async () => {
		uninstall();
	});
}

function install(): void {
	const proto = AssistantMessageComponent.prototype as unknown as PatchableProto;
	const original = proto[ORIGINAL_KEY] ?? proto.updateContent;
	proto[ORIGINAL_KEY] = original;
	proto.updateContent = function patchedUpdateContent(message, isStreaming) {
		original.call(this, message, isStreaming);
		applyTails(this as unknown as AssistantMessageInternals, message);
	};
}

function uninstall(): void {
	currentTheme = undefined;
	const proto = AssistantMessageComponent.prototype as unknown as PatchableProto;
	const original = proto[ORIGINAL_KEY];
	if (!original) return;
	proto.updateContent = original;
	delete proto[ORIGINAL_KEY];
}

/**
 * Mirrors the thinking-run grouping of the original `updateContent`: consecutive thinking
 * contents form one run, empty runs are skipped, and only runs with a visible component get
 * a `MouseRegion`. Regions therefore line up 1:1 with the runs that rendered something.
 */
function applyTails(component: AssistantMessageInternals, message: AssistantMessage): void {
	const labelVisible = component.hiddenThinkingLabel.trim().length > 0;
	const regions = component.contentContainer.children.filter(
		(child): child is MouseRegion => child instanceof MouseRegion,
	);

	let runIndex = 0;
	let regionIndex = 0;
	for (let i = 0; i < message.content.length; i++) {
		if (message.content[i].type !== "thinking") continue;

		const blocks: string[] = [];
		for (; i < message.content.length; i++) {
			const content = message.content[i];
			if (content.type !== "thinking") break;
			const text = content.thinking.trim();
			if (text) blocks.push(text);
		}
		i--;
		if (blocks.length === 0) continue;

		const index = runIndex++;
		const hidden = component.thinkingVisibilityOverrides.get(index) ?? component.hideThinkingBlock;
		// The original renders nothing for a hidden run with an empty label.
		if (hidden && !labelVisible) continue;

		const region = regions[regionIndex++];
		if (!region || !hidden) continue;
		// MouseRegion.child is readonly in TS but a plain field at runtime. Swapping it keeps
		// the click-to-expand handler, which closes over the run index.
		(region as unknown as { child: Component }).child = new ThinkingTail(blocks.join("\n\n"), component.outputPad);
	}
}

/** Renders the last TAIL_LINES visual lines of a thinking run; all but the last are faded. */
class ThinkingTail implements Component {
	private readonly text: string;
	private readonly pad: number;
	private cache?: { width: number; lines: string[] };

	constructor(text: string, pad: number) {
		this.text = text;
		this.pad = pad;
	}

	render(width: number): string[] {
		if (this.cache?.width === width) return this.cache.lines;
		const theme = currentTheme;
		const pad = Math.min(this.pad, Math.max(0, Math.floor((width - 1) / 2)));
		const innerWidth = Math.max(1, width - pad * 2);
		const margin = " ".repeat(pad);

		// Only the last few source lines can produce the last visual lines; wrapping just those
		// keeps long streamed thoughts cheap to re-render on every delta.
		const sourceLines = this.text
			.replace(/\t/g, "   ")
			.split("\n")
			.map((line) => line.trimEnd())
			.filter((line) => line.length > 0)
			.slice(-TAIL_LINES);
		const visual = sourceLines.flatMap((line) => wrapTextWithAnsi(line, innerWidth)).slice(-TAIL_LINES);

		const lines = visual.map((line, idx) => {
			const fitted = truncateToWidth(line, innerWidth);
			const styled = theme ? theme.italic(theme.fg("thinkingText", fitted)) : fitted;
			const faded = idx < visual.length - 1 ? `${DIM_ON}${styled}${DIM_OFF}` : styled;
			return margin + faded;
		});
		this.cache = { width, lines };
		return lines;
	}

	invalidate(): void {
		this.cache = undefined;
	}
}
