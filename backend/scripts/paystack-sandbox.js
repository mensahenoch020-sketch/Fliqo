const { randomUUID } = require('node:crypto');
const { createSandboxClient } = require('../services/paystack-sandbox');
require('dotenv').config({ quiet: true });

async function main() {
  const [command, existingReference, ...rest] = process.argv.slice(2);
  if (rest.length || !['start', 'verify'].includes(command) ||
      (command === 'start' && existingReference) || (command === 'verify' && !existingReference)) {
    throw new Error('Run npm run paystack:sandbox -- start or npm run paystack:sandbox -- verify <reference>.');
  }

  const sandbox = createSandboxClient(process.env.PAYSTACK_TEST_SECRET_KEY);
  if (command === 'verify') return console.log(await sandbox.verify(existingReference));

  const reference = 'fliqo-test-' + randomUUID();
  console.log('Test reference:', reference);
  console.log('If the request times out, verify this reference before trying again.');
  console.log(await sandbox.start(reference));
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
