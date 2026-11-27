# @philongdo/pi-thinking-preview

A [pi](https://github.com/earendil-works/pi) extension. When thinking blocks are hidden (`Ctrl+T` → "Thinking blocks: hidden"), each thinking run shows its **last two lines** instead of the single `Thinking...` label. The line before last is faded.

```
 Then I check the tests.        <- faded
 Finally I write the fix.
```

- While the model streams, the two lines scroll as new thinking arrives.
- Click the preview to expand the full block, same as clicking the label.
- `Ctrl+T` again shows full thinking blocks, unchanged.

## Install

```bash
pi install ./path/to/pi-thinking-preview      # or: pi -e ./path/to/pi-thinking-preview
```

## How it works

pi has no per-block hook for hidden thinking. The extension wraps `AssistantMessageComponent.prototype.updateContent`: after pi builds the message, every hidden thinking run's `MouseRegion` gets its label swapped for a 2-line tail component. The patch is removed on `session_shutdown` and is safe across `/reload`.

It reads private fields of `AssistantMessageComponent` (`contentContainer`, `hideThinkingBlock`, `hiddenThinkingLabel`, `outputPad`, `thinkingVisibilityOverrides`) and `MouseRegion.child`. A pi update that renames them breaks the extension; `npm test` catches that.

Tested against pi 1.6.0.

## Develop

```bash
npm install --ignore-scripts
npm run typecheck
npm test
```
