import { resolveGatewayUrl } from "@mgy-toolkit/gateway-client";

export function formatUsage(defaultGateway = resolveGatewayUrl()) {
  return `mgy-cli — Herdr-friendly line client for agy sessions via Multigravity

Usage:
  mgy-cli [options] [session-id]
  mgy-cli --list
  mgy-cli --continue
  mgy-cli --new

Options:
  -a, --attach ID       Attach to a session (full or unique id prefix)
  -c, --continue        Continue most recent session (cwd match first, else global)
  -n, --new             Start a new session (default when no session is given)
  -l, --list            List recent sessions and exit
  -m, --model MODEL     Model id/name for new sessions and outgoing messages
      --dir PATH        Workspace directory for new sessions (default: cwd)
      --history N       Messages to show when attaching (default: 8)
      --auto-approve    Auto-confirm permission/approval cards
      --gateway URL     mgy gateway URL (default: ${defaultGateway})
      --no-color        Disable ANSI styling
  -h, --help            Show this help

Interactive commands:
  /help  /new [prompt]  /list  /attach <id|#|title>  /history [N]
  /status  /stop  /proceed  /model [query]  /quit
  Lines ending with \\ continue on the next line.
  While a turn runs, typed text is queued (WHEN_IDLE); approval cards accept
  option number, y / n, text for write-in, or s to skip.
`;
}

export function parseArgs(argv, { env = process.env, cwd = process.cwd() } = {}) {
  const defaultGateway = resolveGatewayUrl(undefined, env);
  const opts = {
    attach: null,
    cont: false,
    fresh: false,
    list: false,
    model: null,
    dir: cwd,
    dirExplicit: false,
    history: 8,
    autoApprove: false,
    gateway: defaultGateway,
    gatewayExplicit: false,
    noColor: false,
    help: false,
    positional: [],
  };

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => {
      if (i + 1 >= argv.length) throw new Error(`missing value for ${a}`);
      return argv[++i];
    };
    switch (a) {
      case "-h":
      case "--help":
        opts.help = true;
        break;
      case "-a":
      case "--attach":
        opts.attach = next();
        break;
      case "-c":
      case "--continue":
        opts.cont = true;
        break;
      case "-n":
      case "--new":
        opts.fresh = true;
        break;
      case "-l":
      case "--list":
        opts.list = true;
        break;
      case "-m":
      case "--model":
        opts.model = next();
        break;
      case "--dir":
        opts.dir = next();
        opts.dirExplicit = true;
        break;
      case "--history":
        opts.history = Math.max(1, Math.min(100, parseInt(next(), 10) || 8));
        break;
      case "--auto-approve":
        opts.autoApprove = true;
        break;
      case "--gateway":
        opts.gateway = next();
        opts.gatewayExplicit = true;
        break;
      case "--no-color":
        opts.noColor = true;
        break;
      default:
        if (a.startsWith("-")) throw new Error(`unknown option: ${a}`);
        opts.positional.push(a);
    }
  }

  if (opts.positional.length > 0) {
    if (opts.positional.length > 1) {
      throw new Error(`unexpected positional arguments: ${opts.positional.slice(1).join(" ")}`);
    }
    opts.attach = opts.positional[0];
  }

  return opts;
}
