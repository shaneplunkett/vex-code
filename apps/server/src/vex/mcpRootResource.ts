// Some servers publish one origin-wide resource at the root well-known URL.
// Accept it only for the conventional /mcp endpoint, never a tenant path or query.
export const isMcpRootResource = (endpoint: URL, rootResource: unknown) =>
  endpoint.href === `${endpoint.origin}/mcp` &&
  (rootResource === endpoint.origin || rootResource === `${endpoint.origin}/`);
