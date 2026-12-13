// Read-only GA4 aggregate check. No event payloads, cookies or user identifiers.
import { readFileSync } from 'node:fs';
import { GoogleAuth } from 'google-auth-library';

const keyFile = new URL('../dev-key.json', import.meta.url);
const aliases = JSON.parse(readFileSync(new URL('../.firebaserc', import.meta.url))).projects;
const key = JSON.parse(readFileSync(keyFile));
const prod = 'microcuotas-dev';
if (aliases.default !== prod || aliases.prod !== prod || key.project_id !== prod ||
    !key.client_email?.endsWith('@microcuotas-dev.iam.gserviceaccount.com')) {
  throw Error('Check project and service account');
}

const propertyIds = process.argv.slice(2);
if (!propertyIds.length || propertyIds.length > 3 ||
    new Set(propertyIds).size !== propertyIds.length ||
    propertyIds.some(id => !/^[1-9]\d{0,14}$/.test(id))) {
  throw Error('Supply one to three distinct numeric GA4 property IDs');
}

const auth = new GoogleAuth({
  credentials: key,
  scopes: ['https://www.googleapis.com/auth/analytics.readonly'],
});

async function report(client, property) {
  const { data } = await client.request({
    url: 'https://analyticsdata.googleapis.com/v1beta/properties/' + property + ':runReport',
    method: 'POST',
    timeout: 25000,
    data: {
      dateRanges: [{ startDate: '89daysAgo', endDate: 'today' }],
      metrics: [{ name: 'eventCount' }],
      dimensions: [{ name: 'hostName' }],
      limit: '1000',
    },
  });
  const groups = new Map();
  for (const { dimensionValues, metricValues } of data.rows || []) {
    const host = dimensionValues[0].value.toLowerCase();
    const group = host === 'app.microcuotas.com.ar' ? 'production' :
      host === 'formulario.microcuotas.com.ar' ? 'former domain' :
      host === 'microcuotas.com.ar' || host === 'www.microcuotas.com.ar' ? 'public site' :
      /^(formulario-reactjs-f7217|microcuotas-e86ba)\.(firebaseapp\.com|web\.app)$/.test(host)
        ? 'legacy Hosting' : 'other or unknown';
    groups.set(group, (groups.get(group) || 0) + Number(metricValues[0].value));
  }
  console.log('GA4', property, 'read OK; 90-day events by host group', Object.fromEntries(groups));
  if (Number(data.rowCount || 0) > (data.rows || []).length || data.metadata?.subjectToThresholding ||
      data.metadata?.samplingMetadatas?.length || data.metadata?.dataLossFromOtherRow) {
    console.warn('Results may be partial, sampled or thresholded.');
  }
}

try {
  const client = await auth.getClient();
  for (const property of propertyIds) {
    try {
      await report(client, property);
    } catch (error) {
      const problem = error.response?.data?.error;
      const reason = problem?.details?.find(d => d.reason)?.reason;
      const code = ['SERVICE_DISABLED', 'ACCESS_TOKEN_SCOPE_INSUFFICIENT'].includes(reason)
        ? reason : error.response?.status === 403 ? 'permission denied' : 'request failed';
      console.error('GA4', property, code);
      process.exitCode = 1;
    }
  }
} catch {
  console.error('Could not authenticate the Microcuotas service account.');
  process.exitCode = 1;
}
