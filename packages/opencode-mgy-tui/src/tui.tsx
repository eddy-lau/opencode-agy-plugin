import { Plugin } from "@opencode/plugin/tui"
import { MgyApp } from "./ui/MgyApp.tsx"
import { MgyHomeFooterSlot, MgySidebarSlot } from "./ui/StatusSlots.tsx"

/**
 * OpenCode V2 TUI plugin for Multigravity (`mgy`) / Antigravity CLI sessions.
 *
 * Adds the full-screen `/mgy` route, sidebar & home-footer status indicators,
 * and command palette entries using public OpenCode V2 plugin APIs only.
 * Does not emit Herdr socket reports or create OpenCode shadow sessions.
 */
export default Plugin.define({
  id: "mgy.tui",
  setup(context) {
    const unregisterRoute = context.ui.router.register({
      name: "mgy",
      render: (input) => <MgyApp initialData={input.data} />,
    })

    const unregisterSidebar = context.ui.slot({
      append: "sidebar.content",
      render: () => <MgySidebarSlot />,
    })

    const unregisterFooter = context.ui.slot({
      append: "home.footer.status",
      render: () => <MgyHomeFooterSlot />,
    })

    context.keymap.layer(() => ({
      mode: "global",
      priority: 10,
      commands: [
        {
          id: "mgy.open",
          title: "Multigravity: open agy sessions",
          group: "Multigravity",
          description: "Open live Multigravity (mgy) / Antigravity CLI sessions",
          palette: true,
          suggested: true,
          slash: { name: "mgy", arguments: true },
          run: (input) => {
            const arg = (input ?? "").trim()
            context.ui.router.navigate({
              type: "plugin",
              name: "mgy",
              data: arg ? { arg } : undefined,
            })
          },
        },
        {
          id: "mgy.new",
          title: "Multigravity: new agy session",
          group: "Multigravity",
          description: "Start a new agy session in the current OpenCode workspace",
          palette: true,
          run: () => {
            context.ui.router.navigate({
              type: "plugin",
              name: "mgy",
              data: { arg: "new" },
            })
          },
        },
      ],
    }))

    return () => {
      unregisterRoute()
      unregisterSidebar()
      unregisterFooter()
    }
  },
})
