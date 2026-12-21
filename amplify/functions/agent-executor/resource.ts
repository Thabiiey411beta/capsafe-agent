import { defineFunction, secret } from '@aws-amplify/backend';

// The executor is the ONLY component that resolves the supplier secret,
// from Amplify secrets at runtime. The agent/UI layer sees placeholders.
export const agentExecutor = defineFunction({
  name: 'agent-executor',
  entry: './handler.ts',
  environment: { SUPPLIER_API_KEY: secret('SUPPLIER_API_KEY') },
  timeoutSeconds: 30,
});
