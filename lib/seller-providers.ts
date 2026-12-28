export const models = {
  Groq: 'openai/gpt-oss-120b',
  Claude: 'claude-haiku-5-5',
  OpenAI: 'gpt-4.1-mini',
} as const;
export type Provider = keyof typeof models;
export const projectCap = 10;
export function providerFor(model?: string) {
  return (Object.keys(models) as Provider[]).find((p) => models[p] === model);
}
