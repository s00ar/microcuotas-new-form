"use strict";

const {
  createClientifyClient,
  loadClientifyConfig,
  publicError,
} = require("../services/clientify");

const main = async () => {
  const config = loadClientifyConfig();
  const client = createClientifyClient({ apiKey: config.apiKey });
  const response = await client.listClientifyCustomFields();
  const fields = Array.isArray(response?.results) ? response.results : response;
  process.stdout.write(`${JSON.stringify(fields, null, 2)}\n`);
};

main().catch((error) => {
  process.stderr.write(`${JSON.stringify(publicError(error))}\n`);
  process.exitCode = 1;
});
