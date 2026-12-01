import axios from 'axios';

const API_URL = '/api/shifts';

const request = async (promise) => {
  try {
    const response = await promise;
    return response.data;
  } catch (error) {
    throw new Error(error.response?.data?.message || error.message || 'Shift request failed.');
  }
};

const authConfig = (token, config = {}) => ({
  ...config,
  headers: {
    ...config.headers,
    Authorization: `Bearer ${token}`,
  },
});

export const listShifts = (token, filters = {}) => request(
  axios.get(API_URL, authConfig(token, { params: filters })),
);

export const listAllShifts = async (token) => {
  const firstPage = await listShifts(token, { page: 1, limit: 100, status: 'All' });
  const shifts = [...(firstPage.data || [])];
  for (let page = 2; page <= (firstPage.pagination?.totalPages || 1); page += 1) {
    const result = await listShifts(token, { page, limit: 100, status: 'All' });
    shifts.push(...(result.data || []));
  }
  return shifts;
};

export const getShift = (token, id) => request(
  axios.get(`${API_URL}/${encodeURIComponent(id)}`, authConfig(token)),
);

export const createShift = (token, shift) => request(
  axios.post(API_URL, shift, authConfig(token)),
);

export const updateShift = (token, id, shift) => request(
  axios.put(`${API_URL}/${encodeURIComponent(id)}`, shift, authConfig(token)),
);

export const updateShiftStatus = (token, id, status) => request(
  axios.patch(`${API_URL}/${encodeURIComponent(id)}/status`, { status }, authConfig(token)),
);
