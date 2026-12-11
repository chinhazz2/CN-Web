const fs = require('fs');
const path = require('path');

const collectionId = '4d2cd05a-7df9-4ca2-b6d6-363326a13d54';
const base = '{{baseUrl}}';

function request(name, method, route, token, body, tests, pre) {
  const req = {
    method,
    header: [{ key: 'Accept', value: 'application/json' }],
    url: `${base}${route}`,
  };
  if (token) req.auth = { type: 'bearer', bearer: [{ key: 'token', value: `{{${token}}}`, type: 'string' }] };
  if (body !== undefined) {
    req.header.push({ key: 'Content-Type', value: 'application/json' });
    req.body = { mode: 'raw', raw: JSON.stringify(body, null, 2), options: { raw: { language: 'json' } } };
  }
  const events = [];
  if (pre) events.push({ listen: 'prerequest', script: { type: 'text/javascript', exec: pre.split('\n') } });
  if (tests) events.push({ listen: 'test', script: { type: 'text/javascript', exec: tests.split('\n') } });
  return { name, request: req, ...(events.length ? { event: events } : {}) };
}

function statusAndCode(status, code, extra = '') {
  return `pm.test("HTTP ${status}", () => pm.response.to.have.status(${status}));\n` +
    (code ? `pm.test("error code ${code}", () => pm.expect(pm.response.json().error.code).to.eql("${code}"));\n` : '') + extra;
}

function loginRequest(label, email, password, tokenVar) {
  return request(`Setup - ${label} login`, 'POST', '/auth/tokens', null,
    { grantType: 'password', email, password },
    `pm.test("${label} login succeeds", () => pm.response.to.have.status(200));\n` +
    `pm.collectionVariables.set("${tokenVar}", pm.response.json().accessToken);`);
}

function meRequest(label, tokenVar, idVar) {
  return request(`Setup - ${label} profile`, 'GET', '/me', tokenVar, undefined,
    `pm.test("profile loaded", () => pm.response.to.have.status(200));\n` +
    `pm.collectionVariables.set("${idVar}", pm.response.json().id);`);
}

const setup = [
  request('Setup - health and unique run tag', 'GET', '/health', null, undefined,
    'pm.test("service responds", () => pm.response.to.have.status(200));\npm.collectionVariables.set("runTag", Date.now().toString());'),
  loginRequest('super-admin', '{{adminEmail}}', '{{adminPassword}}', 'adminToken'),
  meRequest('super-admin', 'adminToken', 'adminId'),
  loginRequest('user-manager', '{{managerEmail}}', '{{managerPassword}}', 'managerToken'),
  meRequest('user-manager', 'managerToken', 'managerId'),
  loginRequest('auditor', '{{auditorEmail}}', '{{auditorPassword}}', 'auditorToken'),
  meRequest('auditor', 'auditorToken', 'auditorId'),
  loginRequest('member', '{{memberEmail}}', '{{memberPassword}}', 'memberToken'),
  meRequest('member', 'memberToken', 'memberId'),
  request('Setup - get seeded role IDs', 'GET', '/roles?limit=100', 'adminToken', undefined,
    'pm.test("roles loaded", () => pm.response.to.have.status(200));\n' +
    'const rows = pm.response.json().data;\n' +
    'for (const code of ["super-admin", "user-manager", "auditor", "member"]) {\n' +
    '  const role = rows.find((item) => item.code === code);\n' +
    '  pm.expect(role, `seed role ${code}`).to.exist;\n' +
    '  pm.collectionVariables.set(`${code.replace(/-/g, "")}RoleId`, role.id);\n' +
    '}'),
  request('Setup - create target fixture', 'POST', '/users', 'adminToken', {
    email: 'rbac-target-{{runTag}}@example.test', fullName: 'Nguyen RBAC Target', phone: '+84901234500', password: 'Target@2026',
  }, 'pm.test("target fixture created", () => pm.response.to.have.status(201));\n' +
    'pm.collectionVariables.set("targetId", pm.response.json().id);\n' +
    'pm.collectionVariables.set("targetEmail", pm.response.json().email);'),
  request('Setup - create role holder fixture', 'POST', '/users', 'adminToken', {
    email: 'rbac-holder-{{runTag}}@example.test', fullName: 'RBAC Role Holder', password: 'Holder@2026',
  }, 'pm.test("role holder fixture created", () => pm.response.to.have.status(201));\n' +
    'pm.collectionVariables.set("holderId", pm.response.json().id);'),
];

const tests = [
  request('T01 - missing access token', 'GET', '/users', null, undefined, statusAndCode(401, 'UNAUTHENTICATED')),
  request('T02 - member cannot list users', 'GET', '/users', 'memberToken', undefined, statusAndCode(403, 'FORBIDDEN')),
  request('T03 - auditor list includes pagination metadata', 'GET', '/users?page=1&limit=5', 'auditorToken', undefined,
    'pm.test("auditor can read the user list", () => pm.response.to.have.status(200));\n' +
    'const meta = pm.response.json().meta;\n' +
    'pm.test("pagination metadata is complete", () => { for (const key of ["page", "limit", "totalItems", "totalPages"]) pm.expect(meta[key]).to.be.a("number"); });'),
  request('T04 - search matches Nguyen fixture', 'GET', '/users?q=nguyen', 'auditorToken', undefined,
    'pm.test("search succeeds", () => pm.response.to.have.status(200));\n' +
    'pm.test("query matches the seeded test fixture", () => pm.expect(pm.response.json().data.some((user) => /nguyen/i.test(user.fullName))).to.eql(true));'),
  request('T05 - reject limit above 100', 'GET', '/users?limit=500', 'auditorToken', undefined, statusAndCode(400, 'INVALID_QUERY_PARAMETER')),
  request('T06 - manager creates a user', 'POST', '/users', 'managerToken', {
    email: 'rbac-manager-created-{{runTag}}@example.test', fullName: 'Manager Created User', password: 'Created@2026',
  }, 'pm.test("user creation returns 201", () => pm.response.to.have.status(201));\n' +
    'pm.test("Location header is present", () => pm.expect(pm.response.headers.get("Location")).to.include("/api/v1/users/"));\n' +
    'pm.test("password hash is not exposed", () => pm.expect(pm.response.json()).not.to.have.property("passwordHash"));\n' +
    'pm.collectionVariables.set("managerCreatedId", pm.response.json().id);\n' +
    'pm.collectionVariables.set("managerCreatedEmail", pm.response.json().email);'),
  request('T07 - duplicate email is rejected', 'POST', '/users', 'managerToken', {
    email: '{{managerCreatedEmail}}', fullName: 'Duplicate User', password: 'Created@2026',
  }, statusAndCode(409, 'EMAIL_ALREADY_EXISTS')),
  request('T08 - weak password is rejected', 'POST', '/users', 'managerToken', {
    email: 'weak-{{runTag}}@example.test', fullName: 'Weak Password User', password: 'weak',
  }, statusAndCode(400, 'VALIDATION_ERROR',
    'pm.test("password validation names WEAK_PASSWORD", () => pm.expect(pm.response.json().error.details.some((item) => item.issue === "WEAK_PASSWORD")).to.eql(true));')),
  request('T09 - manager cannot grant super-admin on create', 'POST', '/users', 'managerToken', {
    email: 'escalation-{{runTag}}@example.test', fullName: 'Escalation Attempt', password: 'Escalate@2026', roleIds: ['{{superadminRoleId}}'],
  }, statusAndCode(403, 'PRIVILEGE_ESCALATION')),
  request('T10 - patch phone preserves other fields', 'PATCH', '/users/{{targetId}}', 'adminToken', { phone: '+84901234567' },
    'pm.test("phone update succeeds", () => pm.response.to.have.status(200));\n' +
    'const before = pm.response.json();\n' +
    'pm.collectionVariables.set("targetNameBeforePatch", before.fullName);\n' +
    'pm.sendRequest({ url: pm.collectionVariables.get("baseUrl") + "/users/" + pm.collectionVariables.get("targetId"), method: "GET", header: { Authorization: "Bearer " + pm.collectionVariables.get("adminToken") } }, (err, res) => {\n' +
    '  pm.test("other user fields remain unchanged", () => { pm.expect(err).to.equal(null); pm.expect(res.code).to.eql(200); pm.expect(res.json().fullName).to.eql(pm.collectionVariables.get("targetNameBeforePatch")); pm.expect(res.json().phone).to.eql("+84901234567"); });\n' +
    '});'),
  request('T11 - roles field is not accepted by user patch', 'PATCH', '/users/{{targetId}}', 'adminToken', { roles: [] }, statusAndCode(400, 'FIELD_NOT_ALLOWED')),
  request('T12 - administrator cannot lock self', 'PATCH', '/users/{{adminId}}', 'adminToken', { status: 'locked' }, statusAndCode(403, 'SELF_ACTION_FORBIDDEN')),
  request('T13 - assigning the same role twice is idempotent', 'PUT', '/users/{{targetId}}/roles/{{auditorRoleId}}', 'managerToken', undefined,
    'pm.test("first role assignment returns 204", () => pm.response.to.have.status(204));\n' +
    'pm.sendRequest({ url: pm.collectionVariables.get("baseUrl") + "/users/" + pm.collectionVariables.get("targetId") + "/roles/" + pm.collectionVariables.get("auditorRoleId"), method: "PUT", header: { Authorization: "Bearer " + pm.collectionVariables.get("managerToken") } }, (err, res) => {\n' +
    '  pm.test("repeat assignment also returns 204", () => { pm.expect(err).to.equal(null); pm.expect(res.code).to.eql(204); });\n' +
    '});'),
  request('T14 - manager cannot assign super-admin', 'PUT', '/users/{{targetId}}/roles/{{superadminRoleId}}', 'managerToken', undefined,
    statusAndCode(403, 'PRIVILEGE_ESCALATION')),
  request('T15 - removing manager role revokes old token permissions', 'DELETE', '/users/{{managerId}}/roles/{{usermanagerRoleId}}', 'adminToken', undefined,
    'pm.test("role removal returns 204", () => pm.response.to.have.status(204));\n' +
    'pm.sendRequest({ url: pm.collectionVariables.get("baseUrl") + "/users", method: "GET", header: { Authorization: "Bearer " + pm.collectionVariables.get("managerToken") } }, (err, res) => {\n' +
    '  pm.test("existing manager token is re-evaluated and denied", () => { pm.expect(err).to.equal(null); pm.expect(res.code).to.eql(403); pm.expect(res.json().error.code).to.eql("FORBIDDEN"); });\n' +
    '});'),
  request('T16 - user-manager cannot delete users', 'DELETE', '/users/{{targetId}}', 'managerToken', undefined, statusAndCode(403, 'FORBIDDEN')),
  request('T17 - soft delete hides the user and prevents login', 'DELETE', '/users/{{targetId}}', 'adminToken', undefined,
    'pm.test("soft delete returns 204", () => pm.response.to.have.status(204));\n' +
    'pm.sendRequest({ url: pm.collectionVariables.get("baseUrl") + "/users/" + pm.collectionVariables.get("targetId"), method: "GET", header: { Authorization: "Bearer " + pm.collectionVariables.get("adminToken") } }, (err, res) => {\n' +
    '  pm.test("deleted user is not found", () => { pm.expect(err).to.equal(null); pm.expect(res.code).to.eql(404); pm.expect(res.json().error.code).to.eql("USER_NOT_FOUND"); });\n' +
    '});\n' +
    'pm.sendRequest({ url: pm.collectionVariables.get("baseUrl") + "/auth/tokens", method: "POST", header: { "Content-Type": "application/json" }, body: { mode: "raw", raw: JSON.stringify({ grantType: "password", email: pm.collectionVariables.get("targetEmail"), password: "Target@2026" }) } }, (err, res) => {\n' +
    '  pm.test("deleted account cannot log in", () => { pm.expect(err).to.equal(null); pm.expect(res.code).to.eql(401); pm.expect(res.json().error.code).to.eql("INVALID_CREDENTIALS"); });\n' +
    '});'),
  request('T18 - unknown user ID returns USER_NOT_FOUND', 'GET', '/users/000000000000000000000000', 'adminToken', undefined, statusAndCode(404, 'USER_NOT_FOUND')),
  request('T19 setup - create unique custom role fixture', 'POST', '/roles', 'adminToken', {
    code: 'rbac-test-{{runTag}}', name: 'RBAC Test Role', description: 'Temporary Postman fixture', permissions: ['users:read'],
  }, 'pm.test("custom role fixture created", () => pm.response.to.have.status(201));\n' +
    'pm.collectionVariables.set("customRoleId", pm.response.json().id);\n' +
    'pm.collectionVariables.set("customRoleCode", pm.response.json().code);'),
  request('T19 - duplicate role code is rejected', 'POST', '/roles', 'adminToken', {
    code: '{{customRoleCode}}', name: 'Duplicate Role', description: 'Duplicate code check', permissions: [],
  }, statusAndCode(409, 'ROLE_CODE_EXISTS')),
  request('T20 - system role permissions are protected', 'PUT', '/roles/{{memberRoleId}}/permissions', 'adminToken', { permissions: [] },
    statusAndCode(409, 'SYSTEM_ROLE_PROTECTED')),
  request('T21 setup - assign custom role to fixture user', 'PUT', '/users/{{holderId}}/roles/{{customRoleId}}', 'adminToken', undefined,
    'pm.test("role assignment fixture returns 204", () => pm.response.to.have.status(204));'),
  request('T21 - assigned custom role cannot be deleted', 'DELETE', '/roles/{{customRoleId}}', 'adminToken', undefined, statusAndCode(409, 'ROLE_IN_USE')),
  request('T22 - unknown permission code is rejected', 'PUT', '/roles/{{customRoleId}}/permissions', 'adminToken', { permissions: ['not-a-real-permission'] },
    statusAndCode(400, 'PERMISSION_NOT_FOUND')),
  request('T23 - forged role header is ignored', 'GET', '/users', 'memberToken', undefined,
    statusAndCode(403, 'FORBIDDEN').replace('pm.test("error code FORBIDDEN"', 'pm.test("error code FORBIDDEN"') + '\npm.test("request carries forged role header", () => pm.expect(pm.request.headers.get("X-User-Role")).to.eql("super-admin"));',
    'pm.request.headers.add({ key: "X-User-Role", value: "super-admin" });'),
  request('T24 - malformed JSON has a stable error', 'POST', '/auth/tokens', null, undefined,
    statusAndCode(400, 'MALFORMED_JSON')),
];

tests.find((item) => item.name.startsWith('T24')).request.body = {
  mode: 'raw', raw: '{"grantType":', options: { raw: { language: 'json' } },
};
tests.find((item) => item.name.startsWith('T24')).request.header.push({ key: 'Content-Type', value: 'application/json' });

const cleanup = [
  request('Cleanup - remove custom test role from holder', 'DELETE', '/users/{{holderId}}/roles/{{customRoleId}}', 'adminToken', undefined,
    'pm.test("cleanup role removal", () => pm.expect(pm.response.code).to.be.oneOf([204, 404]));'),
  request('Cleanup - delete custom test role', 'DELETE', '/roles/{{customRoleId}}', 'adminToken', undefined,
    'pm.test("cleanup custom role", () => pm.expect(pm.response.code).to.be.oneOf([204, 404]));'),
  request('Cleanup - delete role holder', 'DELETE', '/users/{{holderId}}', 'adminToken', undefined,
    'pm.test("cleanup holder", () => pm.expect(pm.response.code).to.be.oneOf([204, 404]));'),
  request('Cleanup - delete manager-created fixture', 'DELETE', '/users/{{managerCreatedId}}', 'adminToken', undefined,
    'pm.test("cleanup manager-created user", () => pm.expect(pm.response.code).to.be.oneOf([204, 404]));'),
];

const collection = {
  info: {
    _postman_id: collectionId,
    name: 'Ex3-RBAC T01-T24',
    description: 'Bộ kiểm tra theo đề Ex3 Fullstack RBAC. Chạy Setup một lần, T01-T24 theo thứ tự, sau đó chạy Cleanup. Cần backend đã seed và các tài khoản demo trong collection variables.',
    schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
  },
  variable: [
    { key: 'baseUrl', value: 'http://localhost:3001/api/v1' },
    { key: 'adminEmail', value: 'admin@rbac.local' }, { key: 'adminPassword', value: 'Admin@2026' },
    { key: 'managerEmail', value: 'manager@rbac.local' }, { key: 'managerPassword', value: 'Manager@2026' },
    { key: 'auditorEmail', value: 'auditor@rbac.local' }, { key: 'auditorPassword', value: 'Auditor@2026' },
    { key: 'memberEmail', value: 'member@rbac.local' }, { key: 'memberPassword', value: 'Member@2026' },
    ...['adminToken', 'managerToken', 'auditorToken', 'memberToken', 'adminId', 'managerId', 'auditorId', 'memberId',
      'superadminRoleId', 'usermanagerRoleId', 'auditorRoleId', 'memberRoleId', 'runTag', 'targetId', 'targetEmail',
      'targetNameBeforePatch', 'managerCreatedId', 'managerCreatedEmail', 'holderId', 'customRoleId', 'customRoleCode']
      .map((key) => ({ key, value: '' })),
  ],
  item: [
    { name: 'Setup', description: 'Lấy token, role ID và tạo fixture dùng cho T01-T24.', item: setup },
    { name: 'T01-T24', description: 'Chạy theo thứ tự. T15 gỡ quyền manager nên đặt sau T16.', item: tests },
    { name: 'Cleanup', description: 'Xóa các fixture do collection tạo (target của T17 đã bị xóa mềm).', item: cleanup },
  ],
};

const output = path.join(__dirname, 'Ex3-RBAC.postman_collection.json');
fs.writeFileSync(output, `${JSON.stringify(collection, null, 2)}\n`, 'utf8');
console.log(`Wrote ${output}`);
