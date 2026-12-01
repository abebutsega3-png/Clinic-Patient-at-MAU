const API_URL = '/api/admin/reports';

const request = async (path, token, options = {}) => {
  const headers = {
    Authorization: `Bearer ${token}`,
    ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    ...options.headers,
  };
  const response = await fetch(`${API_URL}${path}`, { ...options, headers });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data?.success) {
    const error = new Error(data?.message || `Report request failed (${response.status}).`);
    error.response = { data, status: response.status };
    throw error;
  }
  return { data };
};

const queryString = (params = {}) => {
  const search = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== '' && value !== null && value !== undefined) search.set(key, String(value));
  });
  const result = search.toString();
  return result ? `?${result}` : '';
};

export const systemAdminReportAnalyticsApi = {
  getDepartments: (token) => request('/departments', token),
  getClinicHeads: (token) => request('/clinic-heads', token),
  getUserActivity: (token, params) => request(`/user-activity${queryString(params)}`, token),
  getAuditLogs: (token, params) => request(`/audit-logs${queryString(params)}`, token),
  getClinicReport: (token, slug, params) => request(`/clinic/${encodeURIComponent(slug)}${queryString(params)}`, token),
  getSentReports: (token) => request('/sent', token),
  getSentReport: (token, id) => request(`/sent/${encodeURIComponent(id)}`, token),
  generateReport: (token, body) => request('/generate', token, {
    method: 'POST',
    body: JSON.stringify(body),
  }),
  sendToClinicHead: (token, body) => request('/send-to-clinic-head', token, {
    method: 'POST',
    body: JSON.stringify(body),
  }),
};
