// Amplify Gen 2 backend definition — deploy-ready, not yet deployed.
// Deploy gate: requires Newton's AWS account (see SUBMISSION-PACK.md).
// Packages (@aws-amplify/backend) are installed at deploy time by the
// Amplify skill / `npm create amplify` flow; they are intentionally not
// vendored in this local-first repo.
import { defineBackend } from '@aws-amplify/backend';
import { auth } from './auth/resource';
import { data } from './data/resource';
import { agentExecutor } from './functions/agent-executor/resource';

defineBackend({ auth, data, agentExecutor });
