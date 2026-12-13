import axios from 'axios';

const API_URL = '/api/shift-assignments';

const request = async (promise) => {
  try {
    const response = await promise;
    return response.data;
  } catch (error) {
    throw new Error(error.response?.data?.message || error.message || 'Shift assignment request failed.');
  }
};

const authConfig = (token, config = {}) => ({
  ...config,
  headers: {
    ...config.headers,
    Authorization: `Bearer ${token}`,
  },
});

export const getActiveDepartments = (token) => request(
  axios.get('/api/departments/shift-options', authConfig(token)),
);

export const getAvailableStaff = (token) => request(
  axios.get(`${API_URL}/available-staff`, authConfig(token)),
);

export const getAvailableShifts = (token) => request(
  axios.get(`${API_URL}/available-shifts`, authConfig(token)),
);

export const listShiftAssignments = (token, filters = {}) => request(
  axios.get(API_URL, authConfig(token, { params: filters })),
);

export const listShiftManagementHistory = (token) => request(
  axios.get(`${API_URL}/history`, authConfig(token)),
);

export const createShiftAssignment = (token, assignment) => request(
  axios.post(API_URL, assignment, authConfig(token)),
);

export const getShiftAssignment = (token, id) => request(
  axios.get(`${API_URL}/${encodeURIComponent(id)}`, authConfig(token)),
);

export const updateShiftAssignment = (token, id, assignment) => request(
  axios.put(`${API_URL}/${encodeURIComponent(id)}`, assignment, authConfig(token)),
);

export const cancelShiftAssignment = (token, id) => request(
  axios.patch(`${API_URL}/${encodeURIComponent(id)}/cancel`, {}, authConfig(token)),
);
