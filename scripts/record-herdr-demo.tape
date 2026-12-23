# Reproducible VHS tape for recording the isolated Herdr lifecycle compatibility demo.
# Usage:
#   1. Create a clean sample git repo at /tmp/herdr-demo-app
#   2. Run:
#        herdr session stop opencode-agy-demo 2>/dev/null || true
#        herdr session delete opencode-agy-demo 2>/dev/null || true
#        vhs scripts/record-herdr-demo.tape
#        herdr session stop opencode-agy-demo 2>/dev/null || true
#        herdr session delete opencode-agy-demo 2>/dev/null || true
#   3. Optimize with ffmpeg (palettegen/paletteuse) to docs/assets/herdr-demo.gif

Output "docs/assets/herdr-demo.gif"
Set Shell "zsh"
Set FontFamily "JetBrains Mono"
Set FontSize 14
Set Width 1440
Set Height 860
Set Padding 14
Set WindowBar Colorful
Set Framerate 15
Set TypingSpeed 28ms

Hide
Type "cd /tmp/herdr-demo-app && git checkout -- . && git clean -fdq && herdr --session opencode-agy-demo"
Enter
Sleep 3s
Type "opencode ."
Enter
Sleep 3.5s
Type "/agy new"
Sleep 400ms
Enter
Sleep 3.5s
Show

# 1. Idle state (green hollow circle in Herdr sidebar under agents -> opencode)
Sleep 1.3s

# 2. Send a prompt that runs bun test (Herdr transitions idle -> working -> blocked)
Type "Run bun test and briefly explain why the test fails."
Sleep 400ms
Enter

# 3. Pause on interactive permission modal (pink blocked indicator in Herdr sidebar)
Wait+Screen@35s /Yes, run command/
Sleep 2.4s

# 4. Approve -> Herdr transitions blocked -> working -> idle cleanly
Enter
Wait+Screen@35s /tok\/s/
Sleep 3.2s

Hide
Sleep 500ms
