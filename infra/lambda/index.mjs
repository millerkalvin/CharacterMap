const defaultHeaders = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Content-Type,Authorization',
  'Access-Control-Allow-Methods': 'GET,OPTIONS'
};

const response = (statusCode, body) => ({
  statusCode,
  headers: defaultHeaders,
  body: JSON.stringify(body)
});

export const handler = async (event) => {
  const route = event?.path || event?.resource || '/';

  if (event?.httpMethod === 'OPTIONS') {
    return response(200, { ok: true });
  }

  if (route.endsWith('/health')) {
    return response(200, { ok: true });
  }

  if (route.endsWith('/graph')) {
    // TODO: Replace stub with Neptune Gremlin query logic using NEPTUNE_ENDPOINT/NEPTUNE_PORT.
    return response(200, { nodes: [], edges: [] });
  }

  return response(404, { message: 'Not found' });
};
