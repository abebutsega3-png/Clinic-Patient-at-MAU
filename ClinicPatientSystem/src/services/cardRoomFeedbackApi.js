import axios from 'axios';

const endpoint = '/api/card-room/feedback';

const requestConfig = (token, params, signal) => ({
  headers: { Authorization: `Bearer ${token}` },
  ...(params ? { params } : {}),
  ...(signal ? { signal } : {}),
});

const unwrapData = (response) => {
  if (!response.data?.success) {
    throw new Error(response.data?.message || 'The Card Room feedback request failed.');
  }
  return response.data.data;
};

export async function fetchCardRoomFeedbacks(token, params = {}, signal) {
  const response = await axios.get(endpoint, requestConfig(token, params, signal));
  return unwrapData(response);
}

export async function createCardRoomFeedbackItem(token, feedback) {
  const response = await axios.post(endpoint, feedback, requestConfig(token));
  return unwrapData(response);
}

export async function updateCardRoomFeedbackItem(token, id, updates) {
  const response = await axios.patch(
    `${endpoint}/${encodeURIComponent(id)}/respond`,
    updates,
    requestConfig(token)
  );
  return unwrapData(response);
}
