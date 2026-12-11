import type { Service } from "./types";

/**
 * Everything this page watches. To add a service, add an entry here (README: "Add a service").
 * Keep `id`s stable: history and incidents are stored under them.
 *
 * The web app lives at app.zaun.chat (the zaun-web Worker; also zaun-web.citizen6775.workers.dev).
 * The registry ids are the key ids zaun-web pins (zaun-web src/lib/registries.ts).
 */
export const APP_ORIGIN = "https://app.zaun.chat";

export const SERVICES: Service[] = [
  {
    id: "web-app",
    core: true,
    name: "Web app",
    group: "Zaun app",
    description: "The chat client in your browser",
    link: APP_ORIGIN,
    check: { kind: "page", url: `${APP_ORIGIN}/`, contains: 'id="root"', followAsset: true },
    slowMs: 3000,
  },
  {
    id: "gifs",
    name: "GIF search",
    group: "Zaun app",
    description: "GIF search and GIF links in messages",
    check: { kind: "json", url: `${APP_ORIGIN}/gif/health`, expect: { service: "zaun-gifs" } },
    slowMs: 3000,
  },
  {
    id: "package-relay",
    name: "Bot package relay",
    group: "Zaun app",
    description: "Downloads of bot packages from the built-in registries",
    check: { kind: "json", url: `${APP_ORIGIN}/registry/health`, expect: { service: "zaun-registry" } },
    slowMs: 3000,
  },
  {
    id: "tunnel",
    core: true,
    name: "Connection tunnel",
    group: "Connection",
    description: "How browsers reach the SimpleX relays",
    check: { kind: "websocket", url: "https://simplex-tunnel.citizen6775.workers.dev/v1" },
    slowMs: 3000,
  },
  {
    id: "community-host",
    core: true,
    name: "Community host",
    group: "Connection",
    description: "The zaun.chat community host and its bots",
    check: { kind: "heartbeat" },
    // The VPS's own monitor and the zaun-vps-ops dead-man already alert on this host.
    alert: false,
  },
  {
    id: "official-registry",
    name: "Official bots registry",
    group: "Bot registries",
    description: "The signed catalog of official bots",
    link: "https://github.com/zaunchat/official-bots",
    check: {
      kind: "catalog",
      url: "https://zaunchat.github.io/official-bots/catalog.json",
      registryId: "r0HZNlURVtQ3xfQDMxfyzRtvLr8LrZz3ULRPxMoCjic",
    },
    slowMs: 5000,
  },
  {
    id: "community-registry",
    name: "Community bots registry",
    group: "Bot registries",
    description: "The signed catalog of reviewed community bots",
    link: "https://github.com/zaunchat/community-bots",
    check: {
      kind: "catalog",
      url: "https://zaunchat.github.io/community-bots/catalog.json",
      registryId: "iGJKDGbKvT6pEt0AzLh9MNJtKULj1ssRD2CZlS0wHLk",
    },
    slowMs: 5000,
  },
  {
    id: "docs",
    name: "Documentation",
    group: "Docs",
    description: "Guides and API reference",
    link: "https://zaunchat.github.io/docs/",
    check: { kind: "page", url: "https://zaunchat.github.io/docs/" },
    slowMs: 5000,
  },
  {
    // The docs' "Ask" API (zaun-docs-ask Worker). Its /health answers only to the docs' origin,
    // and says `busy` when the day's answer budget is spent.
    id: "docs-ask",
    name: "Docs Ask",
    group: "Docs",
    description: "Questions answered from the docs",
    check: {
      kind: "json",
      url: "https://zaun-docs-ask.citizen6775.workers.dev/health",
      headers: { origin: "https://zaunchat.github.io" },
      expect: { ok: true },
      degradedIf: { field: "busy", equals: true, detail: "Busy: today's answer budget is used up" },
    },
    slowMs: 3000,
  },
];

export const ACTIVE = SERVICES.filter((s) => !s.disabled && s.check);
