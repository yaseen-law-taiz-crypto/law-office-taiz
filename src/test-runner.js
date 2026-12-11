const assert = require('assert');
const http = require('http');
const app = require('./server');

function request(method, path, body = null, cookie = '') {
  return new Promise((resolve, reject) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      const payload = body ? JSON.stringify(body) : null;
      const req = http.request(
        {
          hostname: '127.0.0.1',
          port,
          path,
          method,
          headers: {
            ...(payload
              ? {
                  'Content-Type': 'application/json',
                  'Content-Length': Buffer.byteLength(payload)
                }
              : {}),
            ...(cookie ? { Cookie: cookie } : {})
          }
        },
        (res) => {
          let raw = '';
          res.on('data', (chunk) => (raw += chunk));
          res.on('end', () => {
            server.close();
            resolve({
              status: res.statusCode,
              headers: res.headers,
              body: raw
            });
          });
        }
      );
      req.on('error', (err) => {
        server.close();
        reject(err);
      });
      if (payload) req.write(payload);
      req.end();
    });
  });
}

(async () => {
  const health = await request('GET', '/api/health');
  assert.strictEqual(health.status, 200, 'Health endpoint should return 200');
  const healthJson = JSON.parse(health.body);
  assert.strictEqual(healthJson.status, 'ok');
  assert.ok(health.headers['x-content-type-options'], 'Helmet security header should be present');

  const unauthSettings = await request('GET', '/api/office/settings');
  assert.strictEqual(unauthSettings.status, 401, 'Protected settings endpoint should require auth');

  const unauthEntries = await request('GET', '/api/office/entries');
  assert.strictEqual(unauthEntries.status, 401, 'Protected entries endpoint should require auth');

  const badLogin = await request('POST', '/api/auth/login', { email: '', password: '' });
  assert.strictEqual(badLogin.status, 400, 'Invalid login payload should return 400');

  const homePage = await request('GET', '/');
  assert.strictEqual(homePage.status, 200, 'Frontend index.html should be served');
  assert.ok(homePage.body.includes('مكتب المحامي ياسين مهيوب الحميري'), 'Brand header preserved');

  console.log('ALL_TESTS_PASSED');
})();
