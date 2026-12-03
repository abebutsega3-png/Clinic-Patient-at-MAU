import axios from 'axios';

const endpoint = '/api/card-room/settings';

const requestConfig = (token, signal) => ({
  headers: { Authorization: `Bearer ${token}` },
  ...(signal ? { signal } : {}),
});

const unwrapData = (response) => {
  if (!response.data?.success) {
    throw new Error(response.data?.message || 'The Card Room settings request failed.');
  }
  return response.data.data;
};

export async function fetchCardRoomSettings(token, signal) {
  const response = await axios.get(endpoint, requestConfig(token, signal));
  return unwrapData(response);
}

export async function saveCardRoomSettings(token, settings) {
  const response = await axios.put(endpoint, settings, requestConfig(token));
  return unwrapData(response);
}

export async function resetCardRoomSettings(token) {
  const response = await axios.post(`${endpoint}/reset`, {}, requestConfig(token));
  return unwrapData(response);
}
