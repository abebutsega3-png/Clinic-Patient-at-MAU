import axios from 'axios';

const endpoint = '/api/card-room/reports';

export async function fetchCardRoomReport(token, params, signal) {
  const response = await axios.get(endpoint, {
    headers: { Authorization: `Bearer ${token}` },
    params,
    signal,
  });
  if (!response.data?.success || !response.data?.data) {
    throw new Error(response.data?.message || 'The Card Room Report request failed.');
  }
  return response.data.data;
}
