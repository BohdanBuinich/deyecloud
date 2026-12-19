export const loginError = {
  invalidPin: "invalid_pin",
  rateLimited: "rate_limited",
  unavailable: "unavailable",
  notConfigured: "operator_not_configured",
} as const;

export type LoginError = typeof loginError[keyof typeof loginError];
