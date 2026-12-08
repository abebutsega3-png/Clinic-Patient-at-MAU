import axios from 'axios';

const endpoint = '/api/card-room/incoming';

const requestConfig = (token, params) => ({
  headers: { Authorization: `Bearer ${token}` },
  ...(params ? { params } : {}),
});

const unwrapData = (response) => {
  if (!response.data?.success) {
    throw new Error(response.data?.message || 'The incoming documents request failed.');
  }
  return response.data.data;
};

export async function fetchIncomingExamEmergencyRecords(token, params = {}) {
  const response = await axios.get(endpoint, requestConfig(token, params));
  return unwrapData(response);
}

export async function fetchIncomingExamEmergencyFolderHistory(token, patientRecordId, signal) {
  const response = await axios.get(
    `/api/card-room/patients/${encodeURIComponent(patientRecordId)}/history`,
    {
      headers: { Authorization: `Bearer ${token}` },
      signal,
    }
  );
  return unwrapData(response);
}

export async function confirmIncomingExamEmergencyRecord(token, visitId) {
  try {
    const response = await axios.patch(
      `${endpoint}/${encodeURIComponent(visitId)}/confirm`,
      {},
      requestConfig(token)
    );
    return unwrapData(response);
  } catch (error) {
    const serverMessage = error && typeof error === 'object'
      ? error.response?.data?.message
      : '';
    throw new Error(
      serverMessage
        || (error instanceof Error ? error.message : '')
        || 'Unable to confirm folder receipt.'
    );
  }
}

export async function flagIncomingExamEmergencyRecord(token, visitId, handoverIssueNote) {
  try {
    const response = await axios.patch(
      `${endpoint}/${encodeURIComponent(visitId)}/flag-issue`,
      { handoverIssueNote },
      requestConfig(token)
    );
    return unwrapData(response);
  } catch (error) {
    const serverMessage = error && typeof error === 'object'
      ? error.response?.data?.message
      : '';
    throw new Error(
      serverMessage
        || (error instanceof Error ? error.message : '')
        || 'Unable to report the handover issue.'
    );
  }
}
