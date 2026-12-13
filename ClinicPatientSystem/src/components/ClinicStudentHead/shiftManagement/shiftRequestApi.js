import axios from 'axios';

const API_URL = '/api/shift-requests';

const authConfig = (token, config = {}) => ({
  ...config,
  headers: {
    ...config.headers,
    Authorization: `Bearer ${token}`,
  },
});

const request = async (promise) => {
  try {
    const response = await promise;
    return response.data;
  } catch (requestError) {
    const error = new Error(
      requestError.response?.data?.message ||
      requestError.message ||
      'Shift request failed.'
    );
    error.status = requestError.response?.status;
    error.checks = requestError.response?.data?.checks || null;
    throw error;
  }
};

export const getShiftRequestOptions = (token) =>
  request(axios.get(`${API_URL}/options`, authConfig(token)));

export const getClinicHeadShiftRequestOptions = (token) =>
  request(axios.get(`${API_URL}/head/options`, authConfig(token)));

export const listMyShiftRequests = (token) =>
  request(axios.get(`${API_URL}/mine`, authConfig(token)));

export const submitShiftRequest = (token, payload) =>
  request(axios.post(API_URL, payload, authConfig(token)));

export const createClinicHeadShiftRequest = (token, payload) =>
  request(axios.post(`${API_URL}/head`, payload, authConfig(token)));

export const listShiftRequests = (token, filters = {}) =>
  request(axios.get(API_URL, authConfig(token, { params: filters })));

export const decideShiftRequest = (token, id, decision, options = {}) =>
  request(axios.patch(
    `${API_URL}/${encodeURIComponent(id)}/decision`,
    {
      decision,
      decisionNote: options.decisionNote || '',
      ...(decision === 'Approved'
        ? { confirmCoverageGaps: options.confirmCoverageGaps === true }
        : {}),
    },
    authConfig(token),
  ));
