// T3 has no Codex hook review UI. Skip per-hook approval for enabled hooks,
// including plugin hooks, without overriding Codex's project trust.
export const VEX_CODEX_THREAD_CONFIG = { bypass_hook_trust: true } as const;
