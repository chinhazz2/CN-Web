require('dotenv').config();
const path = require('path');
const mongoose = require('mongoose');
const express = require('express');
const cors = require('cors');
const authRoutes = require('./routes/auth');
const userRoutes = require('./routes/users');
const roleRoutes = require('./routes/roles');
const permissionRoutes = require('./routes/permissions');
const { authenticate } = require('./middleware/auth');
const { ApiError, fail, sendError, asyncRoute } = require('./utils/http');

const app = express();
const API_PREFIX = '/api/v1';
const frontendPath = path.resolve(__dirname, '..', 'frontend');

function allowedOrigins() {
  const configured = (process.env.CORS_ORIGINS || 'http://localhost:3001,http://127.0.0.1:3001,http://localhost:5500,http://127.0.0.1:5500')
    .split(',').map((origin) => origin.trim()).filter(Boolean);
  return [...new Set([...configured, 'https://chinh-rbac.netlify.app'])];
}

app.disable('x-powered-by');
app.use(cors({
  origin(origin, callback) {
    if (!origin || allowedOrigins().includes(origin)) return callback(null, true);
    return callback(null, false);
  },
  methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'If-None-Match', 'X-Request-ID'],
  exposedHeaders: ['Location', 'ETag'],
  optionsSuccessStatus: 204,
  maxAge: 600,
}));
app.use(express.json({ limit: '1mb', strict: true }));

app.get('/health', (req, res) => res.json({
  status: 'ok',
  database: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected',
}));

app.use(API_PREFIX, authRoutes);
app.use(API_PREFIX, authenticate, userRoutes, roleRoutes, permissionRoutes);

// The same Node service can serve both the React page and API during a single-host deployment.
app.use(express.static(frontendPath, { extensions: ['html'] }));
app.use((req, res, next) => {
  if (req.method === 'GET' && !req.path.startsWith(`${API_PREFIX}/`) && req.path !== API_PREFIX) {
    return res.sendFile(path.join(frontendPath, 'index.html'), (error) => error && next(error));
  }
  return next(fail(404, 'ENDPOINT_NOT_FOUND', 'Không tìm thấy endpoint.'));
});

app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  if (err && (err.type === 'entity.parse.failed' || err instanceof SyntaxError && err.status === 400 && 'body' in err)) {
    return sendError(res, 400, 'MALFORMED_JSON', 'Body không phải JSON hợp lệ.');
  }
  if (err && err.code === 11000) {
    const field = Object.keys(err.keyPattern || {})[0];
    const code = field === 'code' ? 'ROLE_CODE_EXISTS' : 'EMAIL_ALREADY_EXISTS';
    const message = field === 'code' ? 'Mã vai trò đã tồn tại.' : 'Email đã tồn tại.';
    return sendError(res, 409, code, message);
  }
  if (err && err.name === 'ValidationError') {
    const details = Object.entries(err.errors || {}).map(([field, item]) => ({
      field, issue: 'INVALID_VALUE', message: `Giá trị ${field} không hợp lệ.`,
    }));
    return sendError(res, 400, 'VALIDATION_ERROR', 'Dữ liệu không hợp lệ.', details);
  }
  if (err instanceof ApiError) return sendError(res, err.status, err.code, err.message, err.details);

  console.error('Unhandled API error:', err && err.message ? err.message : err);
  return sendError(res, 500, 'INTERNAL_ERROR', 'Đã xảy ra lỗi phía máy chủ.');
});

async function start() {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('MONGODB_URI is required. Copy .env.example to .env and configure it.');
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 10000 });
  const port = Number(process.env.PORT || 3001);
  const server = app.listen(port, () => console.log(`RBAC server listening on port ${port}`));
  const shutdown = async () => {
    server.close();
    await mongoose.disconnect();
    process.exit(0);
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

if (require.main === module) {
  start().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

module.exports = { app, start };
