# Reproducible VHS tape for recording the hero OpenCode + opencode-agy-plugin demo.
# Usage:
#   1. Create a clean sample git repo at /tmp/demo-app with src/paginate.ts and src/paginate.test.ts
#   2. Run: vhs scripts/record-demo.tape
#   3. Optimize with ffmpeg (palettegen/paletteuse) to docs/assets/demo.gif

Output "docs/assets/demo.gif"
Set Shell "zsh"
Set FontFamily "JetBrains Mono"
Set FontSize 14
Set Width 1280
Set Height 800
Set Padding 16
Set WindowBar Colorful
Set Framerate 15
Set TypingSpeed 26ms

Hide
Type "cd /tmp/demo-app && git checkout -- . && git clean -fdq && opencode ."
Enter
Sleep 3s
Type "/agy new"
Sleep 400ms
Enter
Sleep 3.5s
Show

# Clean native OpenCode session with agy/default + sidebar quota
Sleep 1s

# Demonstrate 1-to-1 ACP mode controls: Shift+Tab (Build <-> Plan) & Ctrl+T
Shift+Tab
Sleep 900ms
Shift+Tab
Sleep 500ms
Ctrl+T
Sleep 800ms
Ctrl+T
Sleep 500ms
Ctrl+T
Sleep 500ms

# Prompt Antigravity to fix the bug directly and run bun test once
Type "Edit src/paginate.ts directly to fix the off-by-one bug, then run bun test once to verify."
Sleep 400ms
Enter

# Interactive approval 1 (edit)
Wait+Screen@35s /Yes, allow edit|Yes, run command/
Sleep 1.8s
Enter
Sleep 2s

# Interactive approval 2 (bun test)
Wait+Screen@35s /Yes, run command|Yes, allow edit/
Sleep 1.8s
Enter
Sleep 2s

# Hold on final completed summary + live sidebar quota/context
Wait+Screen@35s /tok\/s/
Sleep 3.2s

Hide
Ctrl+C
Ctrl+C
Sleep 500ms
