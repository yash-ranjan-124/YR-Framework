export const LEVELS = ['debug', 'info', 'warn', 'error', 'silent'] as const;
export const PROVIDERS = ['off', 'openai', 'anthropic', 'langchain', 'langgraph'] as const;
export const DEFAULTS = Object.freeze({
  host: '127.0.0.1',
  port: 3000,
  bodyBytes: 1_048_576,
  timeoutMs: 30_000,
  logLevel: 'info',
  metrics: false,
  aiProvider: 'off',
  aiModel: '',
});
export const MODULE_NAME = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
