import axios from 'axios';

const endpoint = '/api/card-room/attendance';

const requestConfig = (token, signal) => ({
  headers: { Authorization: `Bearer ${token}` },
  ...(signal ? { signal } : {}),
});

const unwrapData = (response) => {
  if (!response.data?.success || response.data?.data == null) {
    throw new Error(response.data?.message || 'The Card Room attendance request failed.');
  }
  return response.data.data;
};

export async function fetchMyCardRoomAttendance(token, signal) {
  const response = await axios.get(`${endpoint}/me`, requestConfig(token, signal));
  const data = unwrapData(response);
  if (!Array.isArray(data.history) || !('today' in data)) {
    throw new Error('The Card Room attendance response was incomplete.');
  }
  return data;
}

export async function checkInCardRoomAttendance(token) {
  const response = await axios.post(`${endpoint}/check-in`, {}, requestConfig(token));
  return unwrapData(response);
}

export async function checkOutCardRoomAttendance(token) {
  const response = await axios.post(`${endpoint}/check-out`, {}, requestConfig(token));
  return unwrapData(response);
}

export async function reportCardRoomAbsence(token, absenceReason) {
  const response = await axios.post(
    `${endpoint}/absent`,
    { absence_reason: absenceReason },
    requestConfig(token)
  );
  return unwrapData(response);
}
