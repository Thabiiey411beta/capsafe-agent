import { defineAuth } from '@aws-amplify/backend';

// Owner-only access: the business owner signs in; the agent never holds
// the owner's credentials.
export const auth = defineAuth({ loginWith: { email: true } });
