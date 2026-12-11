// Override this for a separately hosted frontend.
window.RBAC_API_BASE = window.RBAC_API_BASE || (
  ['localhost', '127.0.0.1'].includes(window.location.hostname)
    ? ''
    : 'https://chinh-rbac-api.onrender.com/api/v1'
);
