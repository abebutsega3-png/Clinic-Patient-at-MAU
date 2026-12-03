import axios from 'axios';

const endpoint = '/api/card-room/folders';

const requestConfig = (token, params, signal) => ({
  headers: { Authorization: `Bearer ${token}` },
  ...(params ? { params } : {}),
  ...(signal ? { signal } : {}),
});

const unwrapData = (response) => {
  if (!response.data?.success) {
    throw new Error(response.data?.message || 'The Individual Folders & Cards request failed.');
  }
  return response.data.data;
};

export async function fetchIndividualFolderAndCards(token, params = {}, signal) {
  const response = await axios.get(endpoint, requestConfig(token, params, signal));
  return unwrapData(response);
}

export async function fetchIndividualFolderAndCardDetail(token, folderId, signal) {
  const response = await axios.get(
    `${endpoint}/${encodeURIComponent(folderId)}`,
    requestConfig(token, undefined, signal)
  );
  return unwrapData(response);
}

export async function updateIndividualFolderAndCard(token, folderId, updates) {
  const response = await axios.patch(
    `${endpoint}/${encodeURIComponent(folderId)}`,
    updates,
    requestConfig(token)
  );
  return unwrapData(response);
}
